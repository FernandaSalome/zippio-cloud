"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "../../../../lib/api";
import { usePanel } from "../../../../lib/panel-context";
import { connectSocket } from "../../../../lib/socket";
import { useToast } from "../../../../lib/toast";
import {
  ago,
  dateTime,
  money,
  PAYMENT_LABEL,
  STATUS_LABEL,
} from "../../../../lib/format";
import type { Order, OrderStatus, Paged } from "../../../../lib/types";
import {
  Button,
  EmptyState,
  LoadingBlock,
  Modal,
  StatusBadge,
  inputClass,
} from "../../../../components/ui";

type GroupKey = "PENDING" | "ACTIVE" | "DELIVERED" | "CANCELLED" | "ALL";

const GROUPS: Array<{ key: GroupKey; label: string }> = [
  { key: "PENDING", label: "Pendientes" },
  { key: "ACTIVE", label: "En curso" },
  { key: "DELIVERED", label: "Entregados" },
  { key: "CANCELLED", label: "Cancelados" },
  { key: "ALL", label: "Todos" },
];

const ACTIVE_STATUSES: OrderStatus[] = [
  "CONFIRMED",
  "READY",
  "ASSIGNED",
  "PICKED_UP",
  "ON_THE_WAY",
];

function matchesGroup(order: Order, group: GroupKey): boolean {
  if (group === "ALL") return true;
  if (group === "ACTIVE") return ACTIVE_STATUSES.includes(order.status);
  return order.status === group;
}

export default function PedidosPage() {
  const { current } = usePanel();
  const toast = useToast();
  const [group, setGroup] = useState<GroupKey>("PENDING");
  const [orders, setOrders] = useState<Order[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Order | null>(null);
  const [rejecting, setRejecting] = useState<Order | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [newIds, setNewIds] = useState<Set<string>>(new Set());
  const seen = useRef<Set<string>>(new Set());

  const statusParam = useMemo(() => {
    if (group === "PENDING") return "PENDING";
    if (group === "DELIVERED") return "DELIVERED";
    if (group === "CANCELLED") return "CANCELLED";
    return undefined; // ACTIVE y ALL se filtran en cliente
  }, [group]);

  const load = useCallback(
    async (targetPage = 1, append = false) => {
      setLoading(true);
      try {
        const qs = new URLSearchParams({
          view: "MERCHANT",
          page: String(targetPage),
          limit: "50",
        });
        if (statusParam) qs.set("status", statusParam);
        const res = await api.get<Paged<Order>>(`/orders?${qs.toString()}`);

        const filtered = res.items.filter((o) => matchesGroup(o, group));
        setOrders((prev) => {
          if (!append) return filtered;
          const known = new Set(prev.map((o) => o.id));
          return [...prev, ...filtered.filter((o) => !known.has(o.id))];
        });
        setPage(res.page);
        setPages(res.pages);
        setTotal(res.total);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "No se pudieron cargar los pedidos.");
      } finally {
        setLoading(false);
      }
    },
    [group, statusParam],
  );

  useEffect(() => {
    setOrders([]);
    void load(1, false);
  }, [load]);

  // ---------- tiempo real ----------
  useEffect(() => {
    const socket = connectSocket();
    if (!socket) return;

    const onIncoming = async (payload: { orderId?: string }) => {
      if (!payload?.orderId) return;
      toast.push("success", "¡Nuevo pedido recibido!");
      setNewIds((prev) => new Set(prev).add(payload.orderId!));
      try {
        const fresh = await api.get<Order>(`/orders/${payload.orderId}`);
        if (matchesGroup(fresh, group)) {
          setOrders((prev) =>
            prev.some((o) => o.id === fresh.id) ? prev : [fresh, ...prev],
          );
        }
      } catch {
        void load(1, false);
      }
    };

    const onStatus = async (payload: { orderId?: string }) => {
      if (!payload?.orderId) return;
      try {
        const fresh = await api.get<Order>(`/orders/${payload.orderId}`);
        setOrders((prev) => {
          const exists = prev.some((o) => o.id === fresh.id);
          if (!exists) return matchesGroup(fresh, group) ? [fresh, ...prev] : prev;
          return matchesGroup(fresh, group)
            ? prev.map((o) => (o.id === fresh.id ? fresh : o))
            : prev.filter((o) => o.id !== fresh.id);
        });
        setDetail((d) => (d && d.id === fresh.id ? fresh : d));
      } catch {
        /* mejor esfuerzo: la siguiente recarga lo corrige */
      }
    };

    socket.on("order:incoming", onIncoming);
    socket.on("order:status", onStatus);
    return () => {
      socket.off("order:incoming", onIncoming);
      socket.off("order:status", onStatus);
    };
  }, [group, load, toast]);

  // ---------- acciones del comercio ----------
  async function decide(order: Order, action: "ACCEPT" | "REJECT", reason?: string) {
    setBusyId(order.id);
    try {
      const updated = await api.post<Order>(`/orders/${order.id}/decision`, {
        action,
        ...(reason ? { reason } : {}),
      });
      setOrders((prev) =>
        matchesGroup(updated, group)
          ? prev.map((o) => (o.id === updated.id ? updated : o))
          : prev.filter((o) => o.id !== updated.id),
      );
      setDetail((d) => (d && d.id === updated.id ? updated : d));
      toast.push(
        action === "ACCEPT" ? "success" : "info",
        action === "ACCEPT"
          ? `Pedido ${updated.code} aceptado`
          : `Pedido ${updated.code} rechazado`,
      );
      if (action === "REJECT") setRejecting(null);
    } catch (err) {
      toast.push("error", err instanceof ApiError ? err.message : "No se pudo procesar la acción.");
    } finally {
      setBusyId(null);
    }
  }

  async function markReady(order: Order) {
    setBusyId(order.id);
    try {
      const updated = await api.post<Order>(`/orders/${order.id}/ready`);
      setOrders((prev) =>
        matchesGroup(updated, group)
          ? prev.map((o) => (o.id === updated.id ? updated : o))
          : prev.filter((o) => o.id !== updated.id),
      );
      setDetail((d) => (d && d.id === updated.id ? updated : d));
      toast.push("success", `${updated.code} listo · avisamos a los repartidores`);
    } catch (err) {
      toast.push("error", err instanceof ApiError ? err.message : "No se pudo marcar como listo.");
    } finally {
      setBusyId(null);
    }
  }

  const visible = orders;
  const counts = {
    PENDING: orders.filter((o) => o.status === "PENDING").length,
  };

  return (
    <div className="space-y-5">
      {/* ---------- Cabecera + filtros ---------- */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Pedidos</h1>
          <p className="text-sm text-muted">
            {current ? `${current.name} · ` : ""}
            {total} en esta vista
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => void load(1, false)}>
          Actualizar
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        {GROUPS.map((g) => (
          <button
            key={g.key}
            type="button"
            onClick={() => setGroup(g.key)}
            className={`rounded-full px-4 py-2 text-sm font-bold transition ${
              group === g.key
                ? "bg-ink text-brand"
                : "bg-white text-muted ring-1 ring-line hover:text-ink"
            }`}
          >
            {g.label}
            {g.key === "PENDING" && counts.PENDING > 0 && (
              <span className="ml-1.5 rounded-full bg-brand px-1.5 py-0.5 text-[10px] font-black text-ink">
                {counts.PENDING}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* ---------- Contenido ---------- */}
      {loading && visible.length === 0 ? (
        <LoadingBlock label="Cargando pedidos…" />
      ) : error ? (
        <EmptyState
          icon="!"
          title="No se pudieron cargar los pedidos"
          hint={error}
          action={<Button onClick={() => void load(1, false)}>Reintentar</Button>}
        />
      ) : visible.length === 0 ? (
        <EmptyState
          icon="🧾"
          title="No hay pedidos en esta vista"
          hint="Cuando llegue un pedido nuevo aparecerá aquí al instante, sin recargar la página."
          action={
            <Button variant="ghost" onClick={() => setGroup("ALL")}>
              Ver todos
            </Button>
          }
        />
      ) : (
        <ul className="grid gap-4 xl:grid-cols-2">
          {visible.map((order) => (
            <OrderCard
              key={order.id}
              order={order}
              isNew={newIds.has(order.id)}
              busy={busyId === order.id}
              onOpen={() => setDetail(order)}
              onAccept={() => void decide(order, "ACCEPT")}
              onReject={() => {
                setRejectReason("");
                setRejecting(order);
              }}
              onReady={() => void markReady(order)}
            />
          ))}
        </ul>
      )}

      {page < pages && (
        <div className="flex justify-center pt-2">
          <Button variant="ghost" onClick={() => void load(page + 1, true)} disabled={loading}>
            {loading ? "Cargando…" : `Cargar más (${page}/${pages})`}
          </Button>
        </div>
      )}

      {/* ---------- Modal detalle ---------- */}
      <Modal
        open={!!detail}
        onClose={() => setDetail(null)}
        title={detail ? `Pedido ${detail.code}` : ""}
        width="max-w-xl"
        footer={
          detail && (
            <div className="flex w-full gap-2">
              <Button variant="ghost" className="flex-1" onClick={() => setDetail(null)}>
                Cerrar
              </Button>
              {detail.status === "PENDING" && (
                <>
                  <Button
                    variant="danger"
                    onClick={() => {
                      setRejectReason("");
                      setRejecting(detail);
                    }}
                    disabled={busyId === detail.id}
                  >
                    Rechazar
                  </Button>
                  <Button
                    className="flex-1"
                    onClick={() => void decide(detail, "ACCEPT")}
                    disabled={busyId === detail.id || detail.paymentStatus !== "PAID"}
                    title={
                      detail.paymentStatus !== "PAID"
                        ? "El cliente aún no confirma el pago"
                        : undefined
                    }
                  >
                    Aceptar pedido
                  </Button>
                </>
              )}
              {detail.status === "CONFIRMED" && (
                <Button
                  className="flex-1"
                  onClick={() => void markReady(detail)}
                  disabled={busyId === detail.id}
                >
                  Marcar listo para recoger
                </Button>
              )}
            </div>
          )
        }
      >
        {detail && <OrderDetail order={detail} />}
      </Modal>

      {/* ---------- Modal rechazo ---------- */}
      <Modal
        open={!!rejecting}
        onClose={() => setRejecting(null)}
        title={`Rechazar ${rejecting?.code ?? ""}`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRejecting(null)}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              disabled={!rejecting || busyId === rejecting.id}
              onClick={() => rejecting && void decide(rejecting, "REJECT", rejectReason)}
            >
              Confirmar rechazo
            </Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-muted">
          El cliente recibirá el aviso. Puedes indicarle el motivo (opcional).
        </p>
        <input
          className={inputClass}
          value={rejectReason}
          onChange={(e) => setRejectReason(e.target.value)}
          placeholder="p. ej. producto agotado"
          maxLength={200}
        />
      </Modal>
    </div>
  );
}

/* ============================================================
   Tarjeta de pedido
   ============================================================ */

function OrderCard({
  order,
  isNew,
  busy,
  onOpen,
  onAccept,
  onReject,
  onReady,
}: {
  order: Order;
  isNew: boolean;
  busy: boolean;
  onOpen: () => void;
  onAccept: () => void;
  onReject: () => void;
  onReady: () => void;
}) {
  return (
    <li
      className={`flex flex-col rounded-2xl border border-line bg-white p-4 transition hover:border-brand-deep/60 hover:shadow-[0_18px_40px_-30px_rgba(20,20,20,.6)] ${
        isNew ? "flash-new" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onOpen}
            className="text-left font-extrabold tracking-tight text-ink hover:text-brand-deep"
          >
            {order.code}
          </button>
          <p className="truncate text-xs text-muted">
            {order.client?.fullName ?? "Cliente"} · {ago(order.createdAt)}
          </p>
        </div>
        <StatusBadge status={order.status} />
      </div>

      <ul className="mt-3 space-y-1 text-sm text-ink">
        {order.items.slice(0, 3).map((it) => (
          <li key={it.id} className="flex justify-between gap-3">
            <span className="truncate">
              <span className="font-bold">{it.quantity}×</span> {it.nameSnapshot}
            </span>
            <span className="shrink-0 text-muted">{money(it.subtotal)}</span>
          </li>
        ))}
        {order.items.length > 3 && (
          <li className="text-xs text-muted">+{order.items.length - 3} artículos más</li>
        )}
      </ul>

      <div className="mt-3 flex items-center justify-between border-t border-line pt-3 text-sm">
        <span className="font-extrabold text-ink">{money(order.total)}</span>
        <span
          className={`text-xs font-semibold ${
            order.paymentStatus === "PAID" ? "text-muted" : "text-amber-600"
          }`}
        >
          {PAYMENT_LABEL[order.paymentMethod]} · {PAYMENT_LABEL[order.paymentStatus]}
        </span>
      </div>

      {order.status === "PENDING" && order.paymentStatus !== "PAID" && (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-700 ring-1 ring-inset ring-amber-200">
          ⏳ Esperando confirmación de pago del cliente
        </p>
      )}

      <div className="mt-3 flex gap-2">
        <Button variant="ghost" size="sm" className="flex-1" onClick={onOpen}>
          Detalle
        </Button>
        {order.status === "PENDING" && (
          <>
            <Button variant="danger" size="sm" onClick={onReject} disabled={busy}>
              Rechazar
            </Button>
            <Button
              size="sm"
              className="flex-1"
              onClick={onAccept}
              disabled={busy || order.paymentStatus !== "PAID"}
              title={
                order.paymentStatus !== "PAID"
                  ? "El cliente aún no confirma el pago"
                  : undefined
              }
            >
              {busy ? "…" : "Aceptar"}
            </Button>
          </>
        )}
        {order.status === "CONFIRMED" && (
          <Button size="sm" className="flex-1" onClick={onReady} disabled={busy}>
            {busy ? "…" : "Marcar listo"}
          </Button>
        )}
        {(order.status === "READY" || order.status === "ASSIGNED") && (
          <span className="flex-1 rounded-lg bg-paper px-3 py-2 text-center text-xs font-semibold text-muted">
            Esperando repartidor
          </span>
        )}
        {(order.status === "PICKED_UP" || order.status === "ON_THE_WAY") && (
          <span className="flex-1 rounded-lg bg-paper px-3 py-2 text-center text-xs font-semibold text-muted">
            En reparto{order.courier?.user?.fullName ? ` · ${order.courier.user.fullName}` : ""}
          </span>
        )}
        {order.status === "DELIVERED" && (
          <span className="flex-1 rounded-lg bg-emerald-50 px-3 py-2 text-center text-xs font-semibold text-emerald-700">
            Completado
          </span>
        )}
      </div>
    </li>
  );
}

/* ============================================================
   Detalle + línea de tiempo
   ============================================================ */

function OrderDetail({ order }: { order: Order }) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={order.status} />
        <span className="rounded-full bg-paper px-2.5 py-1 text-[11px] font-bold text-muted ring-1 ring-inset ring-line">
          {PAYMENT_LABEL[order.paymentMethod]}
        </span>
        <span className="rounded-full bg-paper px-2.5 py-1 text-[11px] font-bold text-muted ring-1 ring-inset ring-line">
          {PAYMENT_LABEL[order.paymentStatus]}
        </span>
        <span className="ml-auto text-xs text-muted">{dateTime(order.createdAt)}</span>
      </div>

      <div className="rounded-xl bg-paper p-4">
        <p className="text-xs font-bold uppercase tracking-wide text-muted">Cliente</p>
        <p className="mt-1 text-sm font-semibold text-ink">
          {order.client?.fullName ?? "—"}
          {order.client?.phone ? ` · ${order.client.phone}` : ""}
        </p>
        {order.address && (
          <p className="mt-1 text-sm text-muted">
            {[order.address.line1, order.address.city].filter(Boolean).join(" · ") ||
              "Dirección registrada"}
          </p>
        )}
        {order.note && (
          <p className="mt-2 rounded-lg bg-brand/25 px-3 py-2 text-sm text-ink">
            📝 {order.note}
          </p>
        )}
      </div>

      <div>
        <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">Artículos</p>
        <ul className="divide-y divide-line rounded-xl border border-line">
          {order.items.map((it) => (
            <li key={it.id} className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
              <div className="min-w-0">
                <p className="font-semibold text-ink">
                  {it.quantity}× {it.nameSnapshot}
                </p>
                {it.notes && <p className="text-xs text-muted">{it.notes}</p>}
              </div>
              <span className="shrink-0 font-semibold text-ink">{money(it.subtotal)}</span>
            </li>
          ))}
        </ul>
        <dl className="mt-3 space-y-1.5 text-sm">
          <div className="flex justify-between text-muted">
            <dt>Subtotal</dt>
            <dd>{money(order.subtotal)}</dd>
          </div>
          <div className="flex justify-between text-muted">
            <dt>Envío</dt>
            <dd>{money(order.deliveryFee)}</dd>
          </div>
          {Number(order.serviceFee) > 0 && (
            <div className="flex justify-between text-muted">
              <dt>Servicio</dt>
              <dd>{money(order.serviceFee)}</dd>
            </div>
          )}
          <div className="flex justify-between border-t border-line pt-2 text-base font-extrabold text-ink">
            <dt>Total</dt>
            <dd>{money(order.total)}</dd>
          </div>
        </dl>
      </div>

      <div>
        <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
          Línea de tiempo
        </p>
        <ol className="relative ml-2 space-y-4 border-l-2 border-line pl-5">
          {order.events.length === 0 && (
            <li className="text-sm text-muted">Sin eventos registrados.</li>
          )}
          {order.events.map((ev) => (
            <li key={ev.id} className="relative">
              <span className="absolute -left-[27px] top-1 size-3 rounded-full bg-brand ring-2 ring-white" />
              <p className="text-sm font-semibold text-ink">{STATUS_LABEL[ev.status]}</p>
              <p className="text-xs text-muted">
                {dateTime(ev.createdAt)}
                {ev.actorRole ? ` · ${ev.actorRole}` : ""}
                {ev.note ? ` · ${ev.note}` : ""}
              </p>
            </li>
          ))}
        </ol>
      </div>

      {order.courier && (
        <div className="rounded-xl bg-ink p-4 text-white">
          <p className="text-xs font-bold uppercase tracking-wide text-brand">Repartidor</p>
          <p className="mt-1 text-sm font-semibold">
            {order.courier.user?.fullName ?? "—"}
            {order.courier.plate ? ` · ${order.courier.plate}` : ""}
          </p>
        </div>
      )}
    </div>
  );
}
