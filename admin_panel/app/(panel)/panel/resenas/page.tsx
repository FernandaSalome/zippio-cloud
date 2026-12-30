"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "../../../../lib/api";
import { usePanel } from "../../../../lib/panel-context";
import { dateTime } from "../../../../lib/format";
import type { Review } from "../../../../lib/types";
import {
  Button,
  EmptyState,
  LoadingBlock,
  Stars,
} from "../../../../components/ui";

export default function ResenasPage() {
  const { current, loading: loadingRestaurants } = usePanel();
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!current) return;
    setLoading(true);
    try {
      const data = await api.get<Review[]>(`/reviews/restaurant/${current.id}`);
      setReviews(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron cargar las reseñas.");
    } finally {
      setLoading(false);
    }
  }, [current]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loadingRestaurants) return <LoadingBlock />;

  if (!current) {
    return (
      <EmptyState
        icon="🏪"
        title="Sin comercio asignado"
        hint="Las reseñas se muestran por comercio. Entra con una cuenta de comercio."
      />
    );
  }

  if (loading && reviews.length === 0) return <LoadingBlock label="Cargando reseñas…" />;
  if (error) {
    return (
      <EmptyState
        icon="!"
        title="No se pudieron cargar las reseñas"
        hint={error}
        action={<Button onClick={() => void load()}>Reintentar</Button>}
      />
    );
  }

  const dist = [5, 4, 3, 2, 1].map((stars) => ({
    stars,
    count: reviews.filter((r) => r.foodStars === stars).length,
  }));
  const max = Math.max(1, ...dist.map((d) => d.count));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Reseñas</h1>
        <p className="text-sm text-muted">Lo que dicen tus clientes tras cada entrega</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Resumen */}
        <section className="rounded-2xl border border-line bg-white p-5">
          <div className="flex items-end gap-3">
            <span className="text-5xl font-extrabold tracking-tight text-ink">
              {Number(current.ratingAvg).toFixed(1)}
            </span>
            <div className="pb-1.5">
              <Stars value={current.ratingAvg} size={18} />
              <p className="text-xs text-muted">
                {current.ratingCount} reseñas
                {current.ratingCount === 0 && " · sé el primero en recibir"}
              </p>
            </div>
          </div>

          <ul className="mt-5 space-y-2">
            {dist.map((d) => (
              <li key={d.stars} className="flex items-center gap-2 text-xs">
                <span className="w-3 font-bold text-muted">{d.stars}</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-paper">
                  <div
                    className="h-full rounded-full bg-brand"
                    style={{ width: `${(d.count / max) * 100}%` }}
                  />
                </div>
                <span className="w-5 text-right font-semibold text-muted">{d.count}</span>
              </li>
            ))}
          </ul>

          <div className="mt-5 rounded-xl bg-paper p-3 text-center text-xs text-muted">
            Solo los clientes con pedido entregado pueden reseñar.
          </div>
        </section>

        {/* Listado */}
        <section className="lg:col-span-2">
          {reviews.length === 0 ? (
            <EmptyState
              icon="⭐"
              title="Aún no tienes reseñas"
              hint="Cuando un cliente califique un pedido entregado aparecerá aquí con su comentario."
            />
          ) : (
            <ul className="space-y-3">
              {reviews.map((r) => (
                <li key={r.id} className="rounded-2xl border border-line bg-white p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-ink text-sm font-black text-brand">
                        {r.author.charAt(0).toUpperCase()}
                      </span>
                      <div>
                        <p className="text-sm font-bold text-ink">{r.author}</p>
                        <p className="text-[11px] text-muted">{dateTime(r.createdAt)}</p>
                      </div>
                    </div>
                    <Stars value={r.foodStars} />
                  </div>
                  {r.comment && (
                    <p className="mt-3 text-sm leading-relaxed text-ink">“{r.comment}”</p>
                  )}
                  {r.deliveryStars != null && (
                    <p className="mt-2 text-[11px] text-muted">
                      Reparto: {r.deliveryStars}/5
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
