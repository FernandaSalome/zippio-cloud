/**
 * Utilidades geográficas del dominio Zippio.
 * Haversine se usa para filtrados baratos (repartidores cercanos, tarifa base);
 * para la ruta exacta se consume la API de Directions (Google/Mapbox).
 */

const EARTH_RADIUS_KM = 6371;

export interface LatLng {
  lat: number;
  lng: number;
}

/** Distancia en kilómetros entre dos coordenadas (fórmula de Haversine). */
export function haversineKm(a: LatLng, b: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

/** Distancia en metros (redondeada). */
export function haversineMeters(a: LatLng, b: LatLng): number {
  return Math.round(haversineKm(a, b) * 1000);
}

/** ETA estimado en minutos: tiempo de preparación + traslado en ciudad. */
export function estimateMinutes(
  distanceKm: number,
  prepTimeMin: number,
  kmPerMinute = 0.33,
): number {
  return Math.max(1, Math.round(prepTimeMin + distanceKm / kmPerMinute));
}

/** Selecciona el punto más cercano de una lista. */
export function nearestOf<T extends LatLng>(
  origin: LatLng,
  points: T[],
): { point: T; distanceKm: number } | null {
  let best: { point: T; distanceKm: number } | null = null;
  for (const point of points) {
    const distanceKm = haversineKm(origin, point);
    if (!best || distanceKm < best.distanceKm) best = { point, distanceKm };
  }
  return best;
}
