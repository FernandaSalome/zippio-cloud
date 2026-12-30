import {
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { haversineKm } from '../../utils/geo';

export interface LatLng {
  lat: number;
  lng: number;
}

interface GeoEntry extends LatLng {
  ts: number;
}

interface KvEntry {
  value: string;
  expiresAt: number | null;
}

/** Entradas geoespaciales más viejas que esto se ignoran en modo memoria. */
const GEO_STALE_MS = 5 * 60_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/**
 * Servicio Redis con **fallback en memoria** para desarrollo local.
 *
 * - Si Redis responde en <3 s  → modo `redis` (producción / Docker).
 * - Si no                      → modo `memory`: mismas operaciones resueltas
 *   en proceso (Map + Haversine), suficiente para probar el backend sin instalar nada.
 *
 * El modo real se activa automáticamente al levantar Redis y reiniciar el API.
 */
@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  readonly client: Redis;
  mode: 'redis' | 'memory' = 'redis';

  private readonly logger = new Logger(RedisService.name);
  private readonly memGeo = new Map<string, Map<string, GeoEntry>>();
  private readonly memKv = new Map<string, KvEntry>();

  constructor(config: ConfigService) {
    const url = config.get<string>('redis.url');
    const commonOptions = {
      connectTimeout: 3_000,
      maxRetriesPerRequest: 1,
      retryStrategy: (times: number) =>
        times <= 3 ? Math.min(times * 300, 1_000) : null,
    };
    this.client = url
      ? new Redis(url, commonOptions)
      : new Redis({
          host: config.get<string>('redis.host'),
          port: config.get<number>('redis.port'),
          password: config.get<string>('redis.password') || undefined,
          ...commonOptions,
        });
    this.client.on('error', () => {
      /* silencioso: se reporta en onModuleInit */
    });
  }

  async onModuleInit() {
    try {
      await withTimeout(this.client.ping(), 3_000);
      this.mode = 'redis';
      this.logger.log('Redis conectado');
    } catch {
      this.mode = 'memory';
      try {
        this.client.disconnect();
      } catch {
        /* noop */
      }
      this.logger.warn(
        'Redis no disponible → MODO MEMORIA (solo desarrollo). ' +
          'Instala Redis o Docker Compose para el modo producción.',
      );
    }
  }

  async onModuleDestroy() {
    if (this.mode === 'redis') {
      await this.client.quit().catch(() => undefined);
    } else {
      try {
        this.client.disconnect();
      } catch {
        /* noop */
      }
    }
  }

  // ============================================================
  // Geo (ubicación de repartidores en tiempo real)
  // ============================================================

  /** Añade/actualiza la posición de un repartidor en el índice geoespacial. */
  async geoSet(key: string, point: LatLng, member: string): Promise<void> {
    if (this.mode === 'memory') {
      let bucket = this.memGeo.get(key);
      if (!bucket) {
        bucket = new Map();
        this.memGeo.set(key, bucket);
      }
      bucket.set(member, { ...point, ts: Date.now() });
      return;
    }
    await this.client.call(
      'GEOADD',
      key,
      String(point.lng),
      String(point.lat),
      member,
    );
  }

  /** Repartidores más cercanos a un punto, ordenados por distancia. */
  async geoNearby(
    key: string,
    point: LatLng,
    radiusKm: number,
    count = 20,
  ): Promise<Array<{ member: string; distanceKm: number }>> {
    if (this.mode === 'memory') {
      const bucket = this.memGeo.get(key);
      if (!bucket) return [];
      const now = Date.now();
      return [...bucket.entries()]
        .filter(([, entry]) => now - entry.ts <= GEO_STALE_MS)
        .map(([member, entry]) => ({
          member,
          distanceKm: haversineKm(point, entry),
        }))
        .filter((r) => r.distanceKm <= radiusKm)
        .sort((a, b) => a.distanceKm - b.distanceKm)
        .slice(0, count);
    }

    const result = (await this.client.call(
      'GEOSEARCH',
      key,
      'FROMLONLAT',
      String(point.lng),
      String(point.lat),
      'BYRADIUS',
      String(radiusKm),
      'km',
      'ASC',
      'COUNT',
      String(count),
      'WITHDIST',
    )) as Array<[string, string]> | null;

    if (!Array.isArray(result)) return [];
    return result.map(([member, dist]) => ({
      member,
      distanceKm: parseFloat(dist),
    }));
  }

  async geoRemove(key: string, member: string): Promise<void> {
    if (this.mode === 'memory') {
      this.memGeo.get(key)?.delete(member);
      return;
    }
    await this.client.call('ZREM', key, member);
  }

  // ============================================================
  // JSON cache / estado
  // ============================================================

  async setJson(key: string, value: unknown, ttlSeconds?: number): Promise<void> {
    const payload = JSON.stringify(value);
    if (this.mode === 'memory') {
      this.memKv.set(key, {
        value: payload,
        expiresAt: ttlSeconds ? Date.now() + ttlSeconds * 1_000 : null,
      });
      return;
    }
    if (ttlSeconds) {
      await this.client.set(key, payload, 'EX', ttlSeconds);
    } else {
      await this.client.set(key, payload);
    }
  }

  async getJson<T>(key: string): Promise<T | null> {
    let raw: string | null;

    if (this.mode === 'memory') {
      const entry = this.memKv.get(key);
      if (!entry) return null;
      if (entry.expiresAt && entry.expiresAt < Date.now()) {
        this.memKv.delete(key);
        return null;
      }
      raw = entry.value;
    } else {
      raw = await this.client.get(key);
    }

    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async del(...keys: string[]): Promise<void> {
    if (this.mode === 'memory') {
      for (const key of keys) {
        this.memKv.delete(key);
        this.memGeo.delete(key);
      }
      return;
    }
    if (keys.length) await this.client.del(...keys);
  }

  async ping(): Promise<string> {
    return this.mode === 'redis' ? this.client.ping() : 'PONG (memory-mode)';
  }
}
