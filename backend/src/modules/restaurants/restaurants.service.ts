import { Injectable, NotFoundException, ForbiddenException, ConflictException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { haversineKm } from '../../utils/geo';
import {
  CreateRestaurantDto,
  RestaurantQueryDto,
  UpdateRestaurantDto,
} from './dto';
import { AuthUser } from '../../common/decorators/current-user.decorator';

@Injectable()
export class RestaurantsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Catálogo público con filtros (búsqueda, categoría, abierto ahora, cercanía). */
  async list(query: RestaurantQueryDto) {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(50, Math.max(1, query.limit ?? 20));

    const where = {
      status: 'ACTIVE',
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' as const } },
              { category: { contains: query.search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
      ...(query.category ? { category: { equals: query.category, mode: 'insensitive' as const } } : {}),
      ...(query.openNow ? { isOpen: true } : {}),
      ...(query.minRating ? { ratingAvg: { gte: query.minRating } } : {}),
    };

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.restaurant.count({ where }),
      this.prisma.restaurant.findMany({
        where,
        orderBy: { name: 'asc' },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          name: true,
          slug: true,
          category: true,
          description: true,
          logoUrl: true,
          coverUrl: true,
          address: true,
          city: true,
          lat: true,
          lng: true,
          ratingAvg: true,
          ratingCount: true,
          isOpen: true,
          minOrder: true,
          deliveryFee: true,
          prepTimeMin: true,
        },
      }),
    ]);

    const origin =
      typeof query.lat === 'number' && typeof query.lng === 'number'
        ? { lat: query.lat, lng: query.lng }
        : null;

    let items = rows.map((r) => ({
      ...r,
      distanceKm: origin ? +haversineKm(origin, r).toFixed(2) : null,
    }));

    if (query.sort === 'distance' && origin) {
      items = items.sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0));
    } else if (query.sort === 'rating') {
      items = items.sort((a, b) => b.ratingAvg - a.ratingAvg);
    }

    return { items, total, page, limit, pages: Math.ceil(total / limit) };
  }

  /** Detalle + menú completo (categorías y productos disponibles). */
  async getOne(idOrSlug: string) {
    const restaurant = await this.prisma.restaurant.findFirst({
      where: {
        OR: [{ id: idOrSlug }, { slug: idOrSlug }],
        status: 'ACTIVE',
      },
      include: {
        categories: {
          orderBy: { sortOrder: 'asc' },
          include: {
            products: {
              where: { isAvailable: true },
              orderBy: { sortOrder: 'asc' },
            },
          },
        },
        reviews: {
          take: 10,
          orderBy: { createdAt: 'desc' },
          include: { client: { select: { fullName: true } } },
        },
      },
    });
    if (!restaurant) throw new NotFoundException('Restaurante no encontrado');

    const { lat, lng, ...rest } = restaurant;
    return {
      ...rest,
      location: { lat, lng },
      menu: restaurant.categories.map((c) => ({
        id: c.id,
        name: c.name,
        sortOrder: c.sortOrder,
        products: c.products.map((p) => ({
          ...p,
          price: Number(p.price),
          categoryId: p.categoryId ?? c.id,
        })),
      })),
      reviews: restaurant.reviews.map((r) => ({ ...r })),
    };
  }

  /** Categorías del catálogo público. */
  async categories(restaurantId: string) {
    return this.prisma.category.findMany({
      where: { restaurantId },
      orderBy: { sortOrder: 'asc' },
    });
  }

  async create(ownerId: string, dto: CreateRestaurantDto) {
    const slug = await this.uniqueSlug(dto.name);
    return this.prisma.restaurant.create({
      data: {
        ownerId,
        slug,
        name: dto.name,
        category: dto.category,
        description: dto.description,
        address: dto.address,
        city: dto.city,
        lat: dto.lat,
        lng: dto.lng,
        phone: dto.phone,
        minOrder: dto.minOrder ?? 0,
        deliveryFee: dto.deliveryFee ?? 1.5,
        prepTimeMin: dto.prepTimeMin ?? 20,
        autoAccept: dto.autoAccept ?? true,
        isOpen: true,
      },
    });
  }

  async update(id: string, ownerId: string, dto: UpdateRestaurantDto) {
    await this.assertOwnership(id, ownerId);
    return this.prisma.restaurant.update({ where: { id }, data: dto });
  }

  async remove(id: string, ownerId: string) {
    await this.assertOwnership(id, ownerId);
    await this.prisma.restaurant.update({
      where: { id },
      data: { status: 'INACTIVE' },
    });
    return { deleted: true };
  }

  /** Restaurantes propios del comercio autenticado. */
  async mine(ownerId: string) {
    return this.prisma.restaurant.findMany({
      where: { ownerId },
      include: { _count: { select: { products: true, orders: true } } },
    });
  }

  /**
   * Métricas del panel de comercio/admin.
   *
   * - MERCHANT → solo sus restaurantes.
   * - ADMIN    → todos (vista global).
   *
   * Devuelve totales, desglose por estado, serie de 7 días, top productos y
   * valoración. Todo calculado en el servidor para no traer pedidos enteros
   * al navegador.
   */
  async stats(user: AuthUser) {
    const isGlobal = user.role === Role.ADMIN;
    const owned = await this.prisma.restaurant.findMany({
      where: isGlobal ? {} : { ownerId: user.id },
      select: { id: true },
    });
    const ids = owned.map((r) => r.id);

    // `undefined` = sin filtro (ADMIN). `{ in: [] }` = nada (comercio sin locales).
    const restaurantId = isGlobal ? undefined : { in: ids };
    const orderWhere: Prisma.OrderWhereInput = { restaurantId };

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfWeek = new Date(startOfToday);
    startOfWeek.setDate(startOfWeek.getDate() - 6); // 7 días naturales incl. hoy

    const [
      totalOrders,
      byStatus,
      todayOrders,
      weekOrders,
      topProducts,
      reviewAgg,
      activeProducts,
      openNow,
    ] = await this.prisma.$transaction([
      this.prisma.order.count({ where: orderWhere }),
      this.prisma.order.groupBy({
        by: ['status'],
        where: orderWhere,
        orderBy: { status: 'asc' },
        _count: true,
      }),
      this.prisma.order.findMany({
        where: { ...orderWhere, createdAt: { gte: startOfToday } },
        select: { total: true, status: true },
      }),
      this.prisma.order.findMany({
        where: { ...orderWhere, createdAt: { gte: startOfWeek } },
        select: { total: true, status: true, createdAt: true },
      }),
      this.prisma.orderItem.groupBy({
        by: ['nameSnapshot'],
        where: { order: orderWhere },
        _sum: { quantity: true, subtotal: true },
        _count: true,
        orderBy: { _sum: { subtotal: 'desc' } },
        take: 8,
      }),
      this.prisma.review.aggregate({
        where: { restaurantId },
        _avg: { foodStars: true, deliveryStars: true },
        _count: { _all: true },
      }),
      this.prisma.product.count({
        where: { ...(restaurantId ? { restaurantId } : {}), isAvailable: true },
      }),
      this.prisma.restaurant.count({
        where: { ...(restaurantId ? { id: restaurantId } : {}), isOpen: true },
      }),
    ]);

    const money = (rows: Array<{ total: unknown; status: string }>) =>
      rows.filter((o) => o.status === 'DELIVERED').reduce((s, o) => s + Number(o.total), 0);
    const count = (rows: Array<{ status: string }>, status: string) =>
      rows.filter((o) => o.status === status).length;

    const deliveredToday = count(todayOrders, 'DELIVERED');
    const revenueToday = money(todayOrders);
    const deliveredWeek = count(weekOrders, 'DELIVERED');
    const revenueWeek = money(weekOrders);

    // Serie de 7 días con los días vacíos rellenos (para pintar la gráfica).
    const series: Array<{ date: string; orders: number; revenue: number }> = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(startOfWeek);
      d.setDate(d.getDate() + i);
      const key = d.toISOString().slice(0, 10);
      const rows = weekOrders.filter(
        (o) => new Date(o.createdAt).toISOString().slice(0, 10) === key,
      );
      series.push({
        date: key,
        orders: rows.length,
        revenue: +money(rows).toFixed(2),
      });
    }

    const statusCount = Object.fromEntries(
      byStatus.map((s) => [s.status, s._count ?? 0]),
    ) as Record<string, number>;

    return {
      scope: isGlobal ? 'ALL' : 'MINE',
      totals: {
        orders: totalOrders,
        pending: statusCount.PENDING ?? 0,
        delivered: statusCount.DELIVERED ?? 0,
        cancelled: statusCount.CANCELLED ?? 0,
        activeProducts,
        openNow,
        restaurants: ids.length,
        ratingAvg: +(reviewAgg._avg.foodStars ?? 0).toFixed(1),
        ratingCount: reviewAgg._count._all,
        ratingDeliveryAvg: reviewAgg._avg.deliveryStars
          ? +reviewAgg._avg.deliveryStars.toFixed(1)
          : null,
      },
      today: {
        orders: todayOrders.length,
        delivered: deliveredToday,
        pending: count(todayOrders, 'PENDING'),
        revenue: +revenueToday.toFixed(2),
      },
      week: {
        orders: weekOrders.length,
        delivered: deliveredWeek,
        revenue: +revenueWeek.toFixed(2),
        avgTicket: deliveredWeek ? +(revenueWeek / deliveredWeek).toFixed(2) : 0,
      },
      byStatus: Object.entries(statusCount)
        .map(([status, value]) => ({ status, count: value }))
        .sort((a, b) => b.count - a.count),
      series,
      topProducts: topProducts.map((p) => ({
        name: p.nameSnapshot,
        quantity: p._sum?.quantity ?? 0,
        orders: p._count ?? 0,
        revenue: Number((p._sum?.subtotal ?? 0).toFixed(2)),
      })),
    };
  }

  // ---------- helpers ----------

  async assertOwnership(restaurantId: string, ownerId: string) {
    const owned = await this.prisma.restaurant.findFirst({
      where: { id: restaurantId, ownerId },
      select: { id: true },
    });
    if (!owned) throw new ForbiddenException('No es tu comercio');
    return owned;
  }

  private async uniqueSlug(name: string): Promise<string> {
    const base =
      name
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') || 'comercio';

    let slug = base;
    let i = 1;
    while (await this.prisma.restaurant.findUnique({ where: { slug } })) {
      slug = `${base}-${++i}`;
    }
    return slug;
  }
}
