import { Logger } from '@nestjs/common';
import {
  OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { Role } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { TrackingService } from '../tracking/tracking.service';

interface SocketUser {
  id: string;
  role: Role;
}

/**
 * Gateway de tiempo real Zippio.
 *
 * Salas:
 *  - user:{userId}        → notificaciones personales (cliente, comercio, repartidor)
 *  - order:{orderId}      → línea de tiempo + ubicación del repartidor
 *  - merchant:{restId}    → pedidos entrantes del comercio
 *  - couriers             → bandeja de pedidos listos (broadcast geográfico MVP)
 *
 * Conexión: io('wss://api/.../realtime', { auth: { token } })
 */
@WebSocketGateway({
  namespace: '/realtime',
  cors: { origin: '*' },
  transports: ['websocket', 'polling'],
})
export class OrdersGateway implements OnGatewayConnection {
  @WebSocketServer() server!: Server;

  private readonly logger = new Logger(OrdersGateway.name);

  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly tracking: TrackingService,
  ) {}

  // ============================================================
  // Conexión + autenticación por JWT
  // ============================================================

  async handleConnection(client: Socket) {
    try {
      const token =
        (client.handshake.auth as { token?: string })?.token ??
        (client.handshake.query as { token?: string })?.token;

      if (!token) throw new Error('Token faltante');

      const payload = await this.jwt.verifyAsync<{ sub: string; role: Role; type: string }>(
        String(token),
      );
      if (payload.type !== 'access') throw new Error('Tipo de token inválido');

      const user: SocketUser = { id: payload.sub, role: payload.role };
      (client.data as { user?: SocketUser }).user = user;

      await client.join(`user:${user.id}`);

      if (user.role === Role.COURIER) {
        await client.join('couriers');
      }

      if (user.role === Role.MERCHANT || user.role === Role.ADMIN) {
        const restaurants = await this.prisma.restaurant.findMany({
          where: user.role === Role.ADMIN ? {} : { ownerId: user.id },
          select: { id: true },
        });
        await Promise.all(restaurants.map((r) => client.join(`merchant:${r.id}`)));
      }

      this.logger.log(`WS conectado: ${user.role} ${user.id}`);
    } catch (err) {
      this.logger.warn(`WS rechazado: ${(err as Error).message}`);
      client.disconnect(true);
    }
  }

  // ============================================================
  // Eventos entrantes
  // ============================================================

  /** El cliente (o cualquier participante) se suscribe a la sala del pedido. */
  @SubscribeMessage('track:join')
  async onTrackJoin(
    client: Socket,
    payload: { orderId?: string },
  ): Promise<{ ok: boolean; error?: string }> {
    const user = (client.data as { user?: SocketUser }).user;
    if (!user || !payload?.orderId) return { ok: false, error: 'Inválido' };

    const order = await this.prisma.order.findUnique({
      where: { id: payload.orderId },
      select: {
        id: true,
        clientId: true,
        courierId: true,
        restaurant: { select: { ownerId: true } },
      },
    });
    if (!order) return { ok: false, error: 'Pedido no encontrado' };

    const isParticipant =
      user.role === Role.ADMIN ||
      order.clientId === user.id ||
      order.restaurant.ownerId === user.id ||
      (order.courierId != null &&
        (await this.prisma.courier.findFirst({
          where: { id: order.courierId, userId: user.id },
          select: { id: true },
        })) != null);

    if (!isParticipant) return { ok: false, error: 'Sin acceso al pedido' };

    await client.join(`order:${payload.orderId}`);
    return { ok: true };
  }

  /**
   * El repartidor reporta su posición (cada 3–5 s, adaptativo en el móvil).
   * Se guarda en Redis (GeoJSON + TTL) y se retransmite a la sala del pedido.
   */
  @SubscribeMessage('location:update')
  async onLocationUpdate(
    client: Socket,
    payload: { orderId?: string; lat: number; lng: number; heading?: number },
  ): Promise<{ ok: boolean; error?: string }> {
    const user = (client.data as { user?: SocketUser }).user;
    if (!user || user.role !== Role.COURIER) {
      return { ok: false, error: 'No autorizado' };
    }
    if (
      typeof payload?.lat !== 'number' ||
      typeof payload?.lng !== 'number' ||
      Math.abs(payload.lat) > 90 ||
      Math.abs(payload.lng) > 180
    ) {
      return { ok: false, error: 'Coordenadas inválidas' };
    }

    const courier = await this.prisma.courier.findUnique({
      where: { userId: user.id },
      select: { id: true },
    });
    if (!courier) return { ok: false, error: 'Repartidor no existe' };

    const point = { lat: payload.lat, lng: payload.lng };

    // 1) Redis: índice geoespacial + estado con TTL (detecta desconexiones)
    await this.tracking.updateCourierLocation(courier.id, point);

    // 2) Retransmitir a los participantes del pedido
    if (payload.orderId) {
      this.emitCourierLocation(payload.orderId, courier.id, point, payload.heading);
    }

    return { ok: true };
  }

  // ============================================================
  // Helpers de emisión (usados por OrdersService)
  // ============================================================

  notifyUser(userId: string, event: string, payload: unknown) {
    this.server?.to(`user:${userId}`).emit(event, payload);
  }

  notifyRestaurant(restaurantId: string, event: string, payload: unknown) {
    this.server?.to(`merchant:${restaurantId}`).emit(event, payload);
  }

  notifyCouriers(event: string, payload: unknown) {
    this.server?.to('couriers').emit(event, payload);
  }

  /** Retransmite la posición del repartidor a la sala del pedido (WS y fallback REST). */
  emitCourierLocation(
    orderId: string,
    courierId: string,
    point: { lat: number; lng: number },
    heading?: number,
  ) {
    this.server?.to(`order:${orderId}`).emit('courier:location', {
      orderId,
      courierId,
      ...point,
      heading: heading ?? null,
      at: Date.now(),
    });
  }

  /** Emite a la sala del pedido + a cliente y repartidor involucrados. */
  notifyOrder(
    order: {
      id: string;
      code: string;
      status: string;
      clientId: string;
      courier?: { user?: { id?: string } } | null;
    },
    event: string,
  ) {
    const payload = {
      orderId: order.id,
      code: order.code,
      status: order.status,
      at: new Date().toISOString(),
    };
    this.server?.to(`order:${order.id}`).emit(event, payload);
    this.notifyUser(order.clientId, event, payload);
    const courierUserId = order.courier?.user?.id;
    if (courierUserId) this.notifyUser(courierUserId, event, payload);
  }
}
