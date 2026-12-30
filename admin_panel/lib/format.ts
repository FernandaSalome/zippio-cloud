/** Utilidades de formato (moneda, fechas, estados de pedido). */
import type { OrderStatus } from "./types";

const moneyFmt = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "COP",
  maximumFractionDigits: 0,
});

const moneyFmtDec = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "COP",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/** `$ 12.500` (enteros) o `$ 12.500,50` cuando trae decimales. */
export function money(value: number): string {
  const n = Number(value ?? 0);
  return Number.isInteger(n) ? moneyFmt.format(n) : moneyFmtDec.format(n);
}

export function dateShort(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("es-CO", { day: "2-digit", month: "short" });
}

export function dateTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("es-CO", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function timeShort(iso: string): string {
  return new Date(iso).toLocaleTimeString("es-CO", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** "hace 3 min" para las actualizaciones en vivo. */
export function ago(iso: string): string {
  const diff = Math.max(0, Date.now() - new Date(iso).getTime());
  const min = Math.floor(diff / 60000);
  if (min < 1) return "ahora";
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  return `hace ${Math.floor(h / 24)} d`;
}

export const STATUS_LABEL: Record<OrderStatus, string> = {
  PENDING: "Pendiente",
  CONFIRMED: "Confirmado",
  READY: "Listo",
  ASSIGNED: "Repartidor asignado",
  PICKED_UP: "Recogido",
  ON_THE_WAY: "En camino",
  DELIVERED: "Entregado",
  CANCELLED: "Cancelado",
};

/** Clase Tailwind de fondo + texto por estado. */
export const STATUS_CLASS: Record<OrderStatus, string> = {
  PENDING: "bg-amber-100 text-amber-800 ring-amber-200",
  CONFIRMED: "bg-sky-100 text-sky-800 ring-sky-200",
  READY: "bg-indigo-100 text-indigo-800 ring-indigo-200",
  ASSIGNED: "bg-violet-100 text-violet-800 ring-violet-200",
  PICKED_UP: "bg-cyan-100 text-cyan-800 ring-cyan-200",
  ON_THE_WAY: "bg-orange-100 text-orange-800 ring-orange-200",
  DELIVERED: "bg-emerald-100 text-emerald-800 ring-emerald-200",
  CANCELLED: "bg-rose-100 text-rose-800 ring-rose-200",
};

export const PAYMENT_LABEL: Record<string, string> = {
  PENDING: "Sin pagar",
  PAID: "Pagado",
  REFUNDED: "Reembolsado",
  CARD: "Tarjeta",
  CASH: "Efectivo",
  WALLET: "Billetera",
};

/** Agrupa los pedidos por día (YYYY-MM-DD) en orden cronológico. */
export function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
}
