"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "../../../lib/api";
import { usePanel } from "../../../lib/panel-context";
import { money, dateShort, STATUS_LABEL, STATUS_CLASS } from "../../../lib/format";
import type { OrderStatus, Stats } from "../../../lib/types";
import {
  Button,
  EmptyState,
  LoadingBlock,
  StatCard,
} from "../../../components/ui";
import { connectSocket } from "../../../lib/socket";

const DAY_NAMES = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];

export default function DashboardPage() {
  const { current, loading: loadingRestaurants } = usePanel();
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [metric, setMetric] = useState<"revenue" | "orders">("revenue");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api.get<Stats>("/restaurants/mine/stats");
      setStats(data);
      setError(null);
      setUpdatedAt(new Date().toISOString());
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron cargar las métricas.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 60_000);
    const socket = connectSocket();
    if (socket) {
      const handler = () => void load();
      socket.on("order:incoming", handler);
      socket.on("order:status", handler);
      return () => {
        window.clearInterval(id);
        socket.off("order:incoming", handler);
        socket.off("order:status", handler);
      };
    }
    return () => window.clearInterval(id);
  }, [load]);

  if (loadingRestaurants || (loading && !stats)) return <LoadingBlock />;
  if (error) {
    return (
      <EmptyState
        icon="!"
        title="No se pudieron cargar las métricas"
        hint={error}
        action={<Button onClick={() => void load()}>Reintentar</Button>}
      />
    );
  }
  if (!stats) return null;

  const { totals, today, week, series, byStatus, topProducts } = stats;
  const maxSeries = Math.max(
    1,
    ...series.map((s) => (metric === "revenue" ? s.revenue : s.orders)),
  );
  const maxStatus = Math.max(1, ...byStatus.map((s) => s.count));
  const maxProduct = Math.max(1, ...topProducts.map((p) => p.revenue));

  return (
    <div className="space-y-6">
      {/* ---------- Cabecera ---------- */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Resumen</h1>
          <p className="text-sm text-muted">
            {new Date().toLocaleDateString("es-CO", {
              weekday: "long",
              day: "numeric",
              month: "long",
            })}
            {updatedAt && ` · actualizado ${new Date(updatedAt).toLocaleTimeString("es-CO", {
              hour: "2-digit",
              minute: "2-digit",
            })}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => void load()}>
            Actualizar
          </Button>
          <span className="rounded-full bg-ink px-3 py-1.5 text-xs font-bold text-brand">
            {stats.scope === "ALL" ? "Vista global (admin)" : "Tu comercio"}
          </span>
        </div>
      </div>

      {/* ---------- KPIs ---------- */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Pedidos hoy"
          value={today.orders}
          hint={`${today.delivered} entregados · ${today.pending} pendientes`}
          icon="🧾"
        />
        <StatCard
          label="Ingresos hoy"
          value={money(today.revenue)}
          hint="Solo pedidos entregados"
          icon="💰"
          accent
        />
        <StatCard
          label="Ticket medio (7 días)"
          value={money(week.avgTicket)}
          hint={`${week.delivered} entregas en la semana`}
          icon="📈"
        />
        <StatCard
          label="Valoración"
          value={`${totals.ratingAvg} ★`}
          hint={`${totals.ratingCount} reseñas · ${totals.activeProducts} productos activos`}
          icon="⭐"
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        {/* ---------- Serie de 7 días ---------- */}
        <section className="rounded-2xl border border-line bg-white p-5 xl:col-span-2">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-ink">Últimos 7 días</h2>
              <p className="text-xs text-muted">
                {money(week.revenue)} en {week.orders} pedidos
              </p>
            </div>
            <div className="flex rounded-lg bg-paper p-1 text-xs font-bold">
              {(
                [
                  ["revenue", "Ingresos"],
                  ["orders", "Pedidos"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setMetric(key)}
                  className={`rounded-md px-3 py-1.5 transition ${
                    metric === key ? "bg-ink text-brand" : "text-muted hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-6 flex h-48 items-stretch gap-2 sm:gap-4">
            {series.map((point, i) => {
              const value = metric === "revenue" ? point.revenue : point.orders;
              const height = Math.max(3, (value / maxSeries) * 100);
              const d = new Date(`${point.date}T12:00:00`);
              const isToday = point.date === new Date().toISOString().slice(0, 10);
              return (
                <div key={point.date} className="group flex h-full flex-1 flex-col items-center gap-2">
                  <span className="text-[11px] font-bold text-muted opacity-0 transition group-hover:opacity-100">
                    {metric === "revenue" ? money(value) : value}
                  </span>
                  <div className="flex min-h-0 w-full flex-1 items-end">
                    <div
                      className={`bar-animate w-full rounded-t-md ${isToday ? "bg-ink" : "bg-brand"} transition group-hover:bg-brand-deep`}
                      style={{
                        height: `${height}%`,
                        animationDelay: `${i * 60}ms`,
                      }}
                    />
                  </div>
                  <span
                    className={`text-[11px] font-semibold ${isToday ? "text-ink" : "text-muted"}`}
                  >
                    {DAY_NAMES[d.getDay()]}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* ---------- Estados ---------- */}
        <section className="rounded-2xl border border-line bg-white p-5">
          <h2 className="font-bold text-ink">Pedidos por estado</h2>
          <p className="text-xs text-muted">{totals.orders} pedidos en total</p>

          <ul className="mt-4 space-y-3">
            {byStatus.length === 0 && (
              <li className="py-6 text-center text-sm text-muted">Sin pedidos todavía.</li>
            )}
            {byStatus.map((s) => (
              <li key={s.status}>
                <div className="flex items-center justify-between text-xs">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ring-inset ${STATUS_CLASS[s.status as OrderStatus]}`}
                  >
                    {STATUS_LABEL[s.status as OrderStatus]}
                  </span>
                  <span className="font-bold text-ink">{s.count}</span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-paper">
                  <div
                    className="h-full rounded-full bg-ink"
                    style={{ width: `${(s.count / maxStatus) * 100}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        {/* ---------- Top productos ---------- */}
        <section className="rounded-2xl border border-line bg-white p-5 xl:col-span-2">
          <div className="flex items-baseline justify-between">
            <h2 className="font-bold text-ink">Más vendidos</h2>
            <span className="text-xs text-muted">por ingresos · 7 días</span>
          </div>

          {topProducts.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted">
              Aún no hay ventas registradas.
            </p>
          ) : (
            <ol className="mt-4 divide-y divide-line">
              {topProducts.map((p, i) => (
                <li key={p.name} className="flex items-center gap-3 py-2.5">
                  <span className="grid size-6 shrink-0 place-items-center rounded-md bg-paper text-[11px] font-black text-muted">
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">
                    {p.name}
                  </span>
                  <span className="hidden text-xs text-muted sm:block">{p.quantity} uds.</span>
                  <div className="hidden h-1.5 w-28 overflow-hidden rounded-full bg-paper sm:block">
                    <div
                      className="h-full rounded-full bg-brand"
                      style={{ width: `${(p.revenue / maxProduct) * 100}%` }}
                    />
                  </div>
                  <span className="w-24 text-right text-sm font-bold text-ink">
                    {money(p.revenue)}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>

        {/* ---------- Atajos ---------- */}
        <section className="flex flex-col gap-4 rounded-2xl border border-line bg-ink p-5 text-white">
          <div>
            <h2 className="font-bold">Acciones rápidas</h2>
            <p className="text-xs text-white/50">
              {dateShort(new Date().toISOString())}
            </p>
          </div>
          <div className="grid gap-2.5">
            <a
              href="/panel/pedidos"
              className="rounded-xl bg-brand px-4 py-3 text-sm font-bold text-ink transition hover:bg-brand-deep"
            >
              Ver pedidos entrantes →
            </a>
            <a
              href="/panel/menu"
              className="rounded-xl bg-white/10 px-4 py-3 text-sm font-bold text-white transition hover:bg-white/20"
            >
              Gestionar menú ({totals.activeProducts} activos)
            </a>
            <a
              href="/panel/comercio"
              className="rounded-xl bg-white/10 px-4 py-3 text-sm font-bold text-white transition hover:bg-white/20"
            >
              Ajustes del comercio
            </a>
          </div>
          <div className="mt-auto grid grid-cols-2 gap-3 border-t border-white/10 pt-4 text-center">
            <div>
              <p className="text-xl font-extrabold text-brand">{totals.delivered}</p>
              <p className="text-[11px] text-white/50">entregados</p>
            </div>
            <div>
              <p className="text-xl font-extrabold text-brand">{totals.cancelled}</p>
              <p className="text-[11px] text-white/50">cancelados</p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
