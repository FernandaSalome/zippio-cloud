import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { RedisService, LatLng } from '../../infra/redis/redis.service';
import { haversineKm } from '../../utils/geo';

const GEO_KEY = 'couriers:geo';

@Injectable()
export class TrackingService {
  constructor(
    private readonly redis: RedisService,
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Actualiza la posición del repartidor.
   * - Redis (siempre): geo + hash con TTL → búsquedas O(log N) y auto-limpieza.
   * - Postgres (throttled 15 s): para la bandeja "disponibles cercanos".
   */
  async updateCourierLocation(courierId: string, point: LatLng): Promise<void> {
    await Promise.all([
      this.redis.geoSet(GEO_KEY, point, courierId),
      this.redis.setJson(`courier:${courierId}:loc`, { ...point, at: Date.now() }, 90),
      this.prisma.courier.updateMany({
        where: {
          id: courierId,
          OR: [
            { lastLocationAt: null },
            { lastLocationAt: { lt: new Date(Date.now() - 15_000) } },
          ],
        },
        data: {
          currentLat: point.lat,
          currentLng: point.lng,
          lastLocationAt: new Date(),
        },
      }),
    ]);
  }

  /** Ubicación más reciente en cache (o de la BD como fallback). */
  async getCourierLocation(courierId: string): Promise<(LatLng & { at?: number }) | null> {
    const cached = await this.redis.getJson<LatLng & { at: number }>(
      `courier:${courierId}:loc`,
    );
    if (cached) return cached;

    const courier = await this.prisma.courier.findUnique({
      where: { id: courierId },
      select: { currentLat: true, currentLng: true, lastLocationAt: true },
    });
    if (!courier || courier.currentLat == null || courier.currentLng == null) {
      return null;
    }
    return {
      lat: courier.currentLat,
      lng: courier.currentLng,
      at: courier.lastLocationAt?.getTime(),
    };
  }

  /** Repartidores en línea dentro de un radio (usado por paneles y matching). */
  async nearbyCouriers(point: LatLng, radiusKm?: number) {
    const radius = radiusKm ?? this.config.get<number>('matching.radiusKm') ?? 5;
    const found = await this.redis.geoNearby(GEO_KEY, point, radius, 50);
    if (found.length === 0) return [];

    const ids = found.map((f) => f.member);
    const couriers = await this.prisma.courier.findMany({
      where: { id: { in: ids }, isOnline: true, isAvailable: true },
      select: {
        id: true,
        vehicleType: true,
        ratingAvg: true,
        user: { select: { fullName: true } },
      },
    });

    const byId = new Map(couriers.map((c) => [c.id, c]));
    return found
      .filter((f) => byId.has(f.member))
      .map((f) => ({ ...byId.get(f.member)!, distanceKm: +f.distanceKm.toFixed(2) }));
  }

  /** Snapshot para la pantalla de tracking del cliente. */
  async orderSnapshot(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        code: true,
        status: true,
        paymentStatus: true,
        estimatedMinutes: true,
        distanceMeters: true,
        placedAt: true,
        confirmedAt: true,
        pickedUpAt: true,
        deliveredAt: true,
        courierId: true,
        courier: { select: { id: true, vehicleType: true, plate: true, user: { select: { fullName: true } } } },
        restaurant: { select: { id: true, name: true, address: true, lat: true, lng: true } },
        address: { select: { line1: true, line2: true, city: true, lat: true, lng: true } },
      },
    });
    if (!order) return null;

    const courierLocation = order.courierId
      ? await this.getCourierLocation(order.courierId)
      : null;

    // Distancia restante estimada repartidor → cliente (solo si ya lo recogió)
    let remainingKm: number | null = null;
    if (courierLocation && ['PICKED_UP', 'ON_THE_WAY'].includes(order.status)) {
      remainingKm = +haversineKm(courierLocation, order.address).toFixed(2);
    }

    return { ...order, courierLocation, remainingKm };
  }
}
