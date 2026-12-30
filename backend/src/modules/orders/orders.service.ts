import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OrderStatus, Prisma, Role } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { RedisService } from '../../infra/redis/redis.service';
import { OrdersGateway } from './orders.gateway';
import { haversineKm, estimateMinutes } from '../../utils/geo';
import {
  CancelOrderDto,
  CreateOrderDto,
  CourierActionDto,
  DecisionDto,
  ListOrdersQueryDto,
} from './dto';
import { AuthUser } from '../../common/decorators/current-user.decorator';

const ORDER_INCLUDE = {
  items: true,
  events: { orderBy: { createdAt: 'asc' as const } },
  address: true,
  client: { select: { id: true, fullName: true, phone: true } },
  courier: {
    select: {
      id: true,
      vehicleType: true,
      plate: true,
      user: { select: { id: true, fullName: true, phone: true } },
    },
  },
  restaurant: {
    select: {
      id: true,
      name: true,
      slug: true,
      address: true,
      lat: true,
      lng: true,
      prepTimeMin: true,
      deliveryFee: true,
      autoAccept: true,
    },
  },
} satisfies Prisma.OrderInclude;

type OrderWithRelations = Prisma.OrderGetPayload<{ include: typeof ORDER_INCLUDE }>;

/** Transiciones permitidas del repartidor: acción → estado destino. */
const COURIER_TRANSITIONS: Record<
  'PICK_UP' | 'START_DELIVERY' | 'DELIVER',
  { to: OrderStatus; from: OrderStatus[] }
> = {
  PICK_UP: { to: 'PICKED_UP', from: ['ASSIGNED'] },
  START_DELIVERY: { to: 'ON_THE_WAY', from: ['PICKED_UP'] },
  DELIVER: { to: 'DELIVERED', from: ['ON_THE_WAY'] },
};

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly gateway: OrdersGateway,
    private readonly config: ConfigService,
  ) {}

  // ============================================================
  // CREACIÓN DE PEDIDO (flujo principal)
  // ============================================================

  async create(clientId: string, dto: CreateOrderDto) {
    // 1) Dirección del cliente (origen para tarifa y ETA)
    const address = await this.prisma.address.findFirst({
      where: { id: dto.addressId, userId: clientId },
    });
    if (!address) throw new NotFoundException('Dirección no válida');

    // 2) Productos: validar disponibilidad y pertenencia al mismo comercio
    const productIds = [...new Set(dto.items.map((i) => i.productId))];
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds } },
      include: { restaurant: true },
    });
    if (products.length !== productIds.length) {
      throw new BadRequestException('Algunos productos no existen');
    }

    const restaurantId = products[0].restaurantId;
    if (products.some((p) => p.restaurantId !== restaurantId)) {
      throw new BadRequestException('Solo puedes pedir de un comercio por vez');
    }
    if (products.some((p) => !p.isAvailable)) {
      throw new BadRequestException('Hay productos agotados o no disponibles');
    }

    const restaurant = products[0].restaurant;
    if (!restaurant.isOpen || restaurant.status !== 'ACTIVE') {
      throw new BadRequestException('El comercio está cerrado');
    }

    // 3) Precios SIEMPRE calculados en el servidor (nunca se confía en el cliente)
    const byId = new Map(products.map((p) => [p.id, p]));
    let subtotal = 0;
    for (const item of dto.items) {
      if (item.quantity < 1 || item.quantity > 50) {
        throw new BadRequestException('Cantidad inválida');
      }
      const product = byId.get(item.productId)!;
      subtotal += Number(product.price) * item.quantity;
    }
    subtotal = +subtotal.toFixed(2);

    if (subtotal < Number(restaurant.minOrder)) {
      throw new BadRequestException(
        `Pedido mínimo de ${Number(restaurant.minOrder).toFixed(2)}`,
      );
    }

    // 4) Tarifa por distancia (Haversine barato; la ruta exacta la paga Google/Mapbox)
    const origin = { lat: restaurant.lat, lng: restaurant.lng };
    const destination = { lat: address.lat, lng: address.lng };
    const distanceKm = haversineKm(origin, destination);

    const fees = this.config.get('fees');
    const deliveryFee = +(fees.deliveryBase + distanceKm * fees.deliveryPerKm).toFixed(2);
    const serviceFee = +(subtotal * fees.serviceRate).toFixed(2);
    const total = +(subtotal + deliveryFee + serviceFee).toFixed(2);

    const kmPerMinute = this.config.get<number>('matching.kmPerMinute') ?? 0.33;
    const estimatedMinutes = estimateMinutes(
      distanceKm,
      restaurant.prepTimeMin,
      kmPerMinute,
    );

    // 5) TRANSACCIÓN atómica: reservar stock + crear pedido + items + auditoría
    const order = await this.prisma.$transaction(
      async (tx) => {
        // Reservar stock de forma pesimista (evita oversell sin bloquear la tabla)
        for (const item of dto.items) {
          const updated = await tx.product.updateMany({
            where: {
              id: item.productId,
              isAvailable: true,
              OR: [{ stockControl: false }, { stock: { gte: item.quantity } }],
            },
            data: { stock: { decrement: item.quantity } },
          });
          if (updated.count === 0) {
            throw new BadRequestException(
              `Sin stock suficiente para: ${byId.get(item.productId)!.name}`,
            );
          }
        }

        const code = await this.nextOrderCode(tx);
        const autoAccept = restaurant.autoAccept;

        return tx.order.create({
          data: {
            code,
            clientId,
            restaurantId,
            addressId: address.id,
            status: autoAccept ? 'CONFIRMED' : 'PENDING',
            paymentStatus: 'PENDING',
            paymentMethod: dto.paymentMethod ?? 'CARD',
            subtotal,
            deliveryFee,
            serviceFee,
            total,
            distanceMeters: Math.round(distanceKm * 1000),
            estimatedMinutes,
            note: dto.note,
            ...(autoAccept ? { confirmedAt: new Date() } : {}),
            items: {
              create: dto.items.map((i) => {
                const p = byId.get(i.productId)!;
                return {
                  productId: p.id,
                  nameSnapshot: p.name,
                  priceSnapshot: p.price,
                  quantity: i.quantity,
                  subtotal: +(Number(p.price) * i.quantity).toFixed(2),
                  notes: i.notes,
                };
              }),
            },
            events: {
              create: {
                status: autoAccept ? 'CONFIRMED' : 'PENDING',
                actorId: clientId,
                actorRole: 'CLIENT',
              },
            },
          },
          include: ORDER_INCLUDE,
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 10_000 },
    );

    // 6) Proceso fuera de la transacción: cache + notificación al comercio
    await this.redis.setJson(`order:${order.id}:state`, {
      status: order.status,
      total: order.total,
      placedAt: order.placedAt,
    }, 3600 * 12);

    this.gateway.notifyRestaurant(restaurantId, 'order:incoming', {
      orderId: order.id,
      code: order.code,
      total: order.total,
      items: order.items.length,
      autoAccept: restaurant.autoAccept,
    });
    this.gateway.notifyUser(clientId, 'order:status', {
      orderId: order.id,
      code: order.code,
      status: order.status,
    });

    return this.serialize(order);
  }

  // ============================================================
  // PAGO SIMULADO
  // ============================================================

  async pay(orderId: string, user: AuthUser) {
    const order = await this.loadOrder(orderId);
    await this.assertAccess(order, user);

    if (order.clientId !== user.id) {
      throw new ForbiddenException('Solo el cliente puede pagar su pedido');
    }
    if (order.paymentStatus === 'PAID') {
      throw new ConflictException('El pedido ya está pagado');
    }
    if (!['PENDING', 'CONFIRMED'].includes(order.status)) {
      throw new BadRequestException('El pedido ya no admite pago');
    }

    // Simulación de pasarela: en producción se confirma vía webhook de Stripe.
    const updated = await this.prisma.order.update({
      where: { id: orderId },
      data: {
        paymentStatus: 'PAID',
        paymentIntentId: `pi_mock_${Date.now()}_${order.code}`,
      },
      include: ORDER_INCLUDE,
    });

    this.gateway.notifyUser(order.clientId, 'order:payment', {
      orderId,
      paymentStatus: 'PAID',
    });

    return this.serialize(updated);
  }

  // ============================================================
  // FLUJO DEL COMERCIO: aceptar / rechazar / listo
  // ============================================================

  async decide(orderId: string, user: AuthUser, dto: DecisionDto) {
    const order = await this.loadOrder(orderId);
    await this.assertAccess(order, user);

    if (!['PENDING', 'CONFIRMED'].includes(order.status)) {
      throw new BadRequestException('El pedido ya fue procesado');
    }

    if (dto.action === 'REJECT') {
      return this.cancelOrder(order, user, dto.reason ?? 'Rechazado por el comercio');
    }

    // ACEPTAR
    if (order.status === 'CONFIRMED') {
      throw new ConflictException('El pedido ya está aceptado');
    }
    if (order.paymentStatus !== 'PAID') {
      throw new BadRequestException('Esperando confirmación de pago del cliente');
    }

    const updated = await this.prisma.order.update({
      where: { id: orderId },
      data: { status: 'CONFIRMED', confirmedAt: new Date() },
      include: ORDER_INCLUDE,
    });
    await this.pushEvent(orderId, 'CONFIRMED', user);

    this.gateway.notifyOrder(updated, 'order:status');
    return this.serialize(updated);
  }

  /** El comercio marca el pedido como listo → se notifica a repartidores cercanos. */
  async markReady(orderId: string, user: AuthUser) {
    const order = await this.loadOrder(orderId);
    await this.assertAccess(order, user);

    if (order.status !== 'CONFIRMED') {
      throw new BadRequestException('El pedido debe estar aceptado primero');
    }

    const updated = await this.prisma.order.update({
      where: { id: orderId },
      data: { status: 'READY' },
      include: ORDER_INCLUDE,
    });
    await this.pushEvent(orderId, 'READY', user);

    this.gateway.notifyOrder(updated, 'order:status');
    this.gateway.notifyCouriers('order:available', {
      orderId: updated.id,
      code: updated.code,
      restaurant: updated.restaurant.name,
      restaurantLat: updated.restaurant.lat,
      restaurantLng: updated.restaurant.lng,
      addressLat: updated.address.lat,
      addressLng: updated.address.lng,
      deliveryFee: updated.deliveryFee,
      distanceMeters: updated.distanceMeters,
      estimatedMinutes: updated.estimatedMinutes,
    });

    return this.serialize(updated);
  }

  // ============================================================
  // FLUJO DEL REPARTIDOR
  // ============================================================

  /** Bandeja de pedidos listos y cercanos. */
  async availableForCourier(user: AuthUser) {
    const courier = await this.prisma.courier.findUnique({
      where: { userId: user.id },
    });
    if (!courier) throw new ForbiddenException('Perfil de repartidor no encontrado');

    const radiusKm = this.config.get<number>('matching.radiusKm') ?? 5;

    // 1) Candidatos por estado (query barata)
    const candidates = await this.prisma.order.findMany({
      where: { status: 'READY', courierId: null, paymentStatus: 'PAID' },
      include: ORDER_INCLUDE,
      take: 200,
    });

    // 2) Filtro de cercanía con Haversine en memoria (o GEOSEARCH en Redis a escala)
    const origin = courier.currentLat != null && courier.currentLng != null
      ? { lat: courier.currentLat, lng: courier.currentLng }
      : null;

    const items = candidates
      .map((o) => {
        const pickup = { lat: o.restaurant.lat, lng: o.restaurant.lng };
        const distanceKm = origin ? haversineKm(origin, pickup) : 0;
        return { ...o, courierDistanceKm: +distanceKm.toFixed(2) };
      })
      .filter((o) => !origin || o.courierDistanceKm <= radiusKm)
      .sort((a, b) => a.courierDistanceKm - b.courierDistanceKm)
      .slice(0, 50);

    return { items: items.map((o) => this.serialize(o)), radiusKm };
  }

  /** Reclamo optimista: solo gana quien llega primero (UPDATE condicional). */
  async claim(orderId: string, user: AuthUser) {
    const courier = await this.prisma.courier.findUnique({
      where: { userId: user.id },
    });
    if (!courier) throw new ForbiddenException('Perfil de repartidor no encontrado');
    if (!courier.isOnline || !courier.isAvailable) {
      throw new BadRequestException('Debes estar en línea y disponible');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.order.updateMany({
        where: { id: orderId, status: 'READY', courierId: null },
        data: { status: 'ASSIGNED', courierId: courier.id },
      });
      if (claimed.count === 0) {
        throw new ConflictException('El pedido ya fue tomado por otro repartidor');
      }
      const order = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        include: ORDER_INCLUDE,
      });
      await tx.orderStatusEvent.create({
        data: {
          orderId,
          status: 'ASSIGNED',
          actorId: user.id,
          actorRole: 'COURIER',
        },
      });
      // Mientras está en ruta al comercio, no debe recibir más pedidos
      await tx.courier.update({
        where: { id: courier.id },
        data: { isAvailable: false },
      });
      return order;
    });

    this.gateway.notifyOrder(result, 'order:status');
    return this.serialize(result);
  }

  /** Actualización de estados: en camino → entregado. */
  async updateStatus(orderId: string, user: AuthUser, dto: CourierActionDto) {
    const courier = await this.prisma.courier.findUnique({
      where: { userId: user.id },
    });
    if (!courier) throw new ForbiddenException('Perfil de repartidor no encontrado');

    const order = await this.loadOrder(orderId);
    if (order.courierId !== courier.id) {
      throw new ForbiddenException('Este pedido no está asignado a ti');
    }

    const transition = COURIER_TRANSITIONS[dto.action];
    if (!transition.from.includes(order.status)) {
      throw new BadRequestException(
        `Transición inválida: ${order.status} → ${transition.to}`,
      );
    }

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.order.update({
        where: { id: orderId },
        data: {
          status: transition.to,
          ...(transition.to === 'PICKED_UP' ? { pickedUpAt: now } : {}),
          ...(transition.to === 'DELIVERED'
            ? { deliveredAt: now, paymentStatus: 'PAID' }
            : {}),
        },
        include: ORDER_INCLUDE,
      });

      await tx.orderStatusEvent.create({
        data: {
          orderId,
          status: transition.to,
          actorId: user.id,
          actorRole: 'COURIER',
        },
      });

      if (transition.to === 'DELIVERED') {
        await tx.courier.update({
          where: { id: courier.id },
          data: {
            isAvailable: true,
            deliveriesCount: { increment: 1 },
          },
        });
      }
      return next;
    });

    if (transition.to === 'DELIVERED') {
      await this.redis.del(`order:${orderId}:state`);
    }

    this.gateway.notifyOrder(updated, 'order:status');
    return this.serialize(updated);
  }

  // ============================================================
  // CANCELACIÓN (cliente) / RECHAZO (comercio)
  // ============================================================

  async cancelByClient(orderId: string, user: AuthUser, dto: CancelOrderDto) {
    const order = await this.loadOrder(orderId);
    if (order.clientId !== user.id) throw new ForbiddenException();
    if (!['PENDING', 'CONFIRMED'].includes(order.status)) {
      throw new BadRequestException('Ya no puedes cancelar este pedido');
    }
    return this.cancelOrder(order, user, dto.reason ?? 'Cancelado por el cliente');
  }

  private async cancelOrder(
    order: OrderWithRelations,
    actor: AuthUser,
    reason: string,
  ) {
    if (!['PENDING', 'CONFIRMED'].includes(order.status)) {
      throw new BadRequestException('El pedido ya no se puede cancelar');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.order.update({
        where: { id: order.id },
        data: {
          status: 'CANCELLED',
          cancelReason: reason,
          // Simulación de reembolso inmediato si ya estaba pagado
          ...(order.paymentStatus === 'PAID'
            ? { paymentStatus: 'REFUNDED' as const }
            : {}),
        },
        include: ORDER_INCLUDE,
      });

      // Devolver stock (solo productos con control de inventario)
      const tracked = await tx.product.findMany({
        where: { id: { in: order.items.map((i) => i.productId).filter(Boolean) as string[] }, stockControl: true },
        select: { id: true },
      });
      const trackedIds = new Set(tracked.map((p) => p.id));
      for (const item of order.items) {
        if (item.productId && trackedIds.has(item.productId)) {
          await tx.product.update({
            where: { id: item.productId },
            data: { stock: { increment: item.quantity } },
          });
        }
      }

      await tx.orderStatusEvent.create({
        data: {
          orderId: order.id,
          status: 'CANCELLED',
          actorId: actor.id,
          actorRole: actor.role,
          note: reason,
        },
      });
      return next;
    });

    this.gateway.notifyOrder(updated, 'order:status');
    return this.serialize(updated);
  }

  // ============================================================
  // LECTURAS
  // ============================================================

  async list(user: AuthUser, query: ListOrdersQueryDto) {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));

    const view =
      query.view ??
      (user.role === Role.CLIENT
        ? 'CLIENT'
        : user.role === Role.MERCHANT
          ? 'MERCHANT'
          : 'MINE');

    let where: Prisma.OrderWhereInput = {};

    if (view === 'ALL' && user.role === Role.ADMIN) {
      where = {};
    } else if (view === 'AVAILABLE' && user.role === Role.COURIER) {
      where = { status: 'READY', courierId: null, paymentStatus: 'PAID' };
    } else if (view === 'MINE' && user.role === Role.COURIER) {
      where = { courier: { userId: user.id } };
    } else if (view === 'MERCHANT' && user.role === Role.MERCHANT) {
      where = { restaurant: { ownerId: user.id } };
    } else if (user.role === Role.CLIENT) {
      where = { clientId: user.id };
    } else if (user.role === Role.MERCHANT) {
      where = { restaurant: { ownerId: user.id } };
    } else if (user.role === Role.COURIER) {
      where = { courier: { userId: user.id } };
    } else {
      where = {};
    }

    if (query.status) {
      where = { ...where, status: query.status as OrderStatus };
    }

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.order.count({ where }),
      this.prisma.order.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: ORDER_INCLUDE,
      }),
    ]);

    return {
      items: rows.map((o) => this.serialize(o)),
      total,
      page,
      limit,
      pages: Math.ceil(total / limit),
    };
  }

  async getOne(orderId: string, user: AuthUser) {
    const order = await this.loadOrder(orderId);
    await this.assertAccess(order, user);
    return this.serialize(order);
  }

  // ============================================================
  // Helpers
  // ============================================================

  private async loadOrder(orderId: string): Promise<OrderWithRelations> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: ORDER_INCLUDE,
    });
    if (!order) throw new NotFoundException('Pedido no encontrado');
    return order;
  }

  /** Control de acceso: cliente, repartidor asignado, dueño del comercio o admin. */
  private async assertAccess(order: OrderWithRelations, user: AuthUser) {
    if (user.role === Role.ADMIN) return;
    if (order.clientId === user.id) return;
    if (order.courier?.user.id === user.id) return;

    const owned = await this.prisma.restaurant.findFirst({
      where: { id: order.restaurantId, ownerId: user.id },
      select: { id: true },
    });
    if (!owned) throw new ForbiddenException('Sin acceso a este pedido');
  }

  private async pushEvent(
    orderId: string,
    status: OrderStatus,
    actor: AuthUser,
    note?: string,
  ) {
    await this.prisma.orderStatusEvent.create({
      data: {
        orderId,
        status,
        actorId: actor.id,
        actorRole: actor.role,
        note,
      },
    });
  }

  /** Contador transaccional para códigos tipo ZIP-2026-000123. */
  private async nextOrderCode(tx: Prisma.TransactionClient): Promise<string> {
    const seq = await tx.sequence.upsert({
      where: { key: 'order' },
      create: { key: 'order', value: 1 },
      update: { value: { increment: 1 } },
    });
    const year = new Date().getFullYear();
    return `ZIP-${year}-${String(seq.value).padStart(6, '0')}`;
  }

  /** Normaliza Decimals a números para respuestas JSON. */
  private serialize(order: OrderWithRelations & Record<string, any>) {
    return {
      ...order,
      subtotal: Number(order.subtotal),
      deliveryFee: Number(order.deliveryFee),
      serviceFee: Number(order.serviceFee),
      total: Number(order.total),
      items: order.items.map((i) => ({
        ...i,
        priceSnapshot: Number(i.priceSnapshot),
        subtotal: Number(i.subtotal),
      })),
    };
  }
}
