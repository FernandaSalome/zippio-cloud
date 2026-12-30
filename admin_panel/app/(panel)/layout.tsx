"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api, session } from "../../lib/api";
import { useSession } from "../../lib/session";
import { PanelProvider, usePanel } from "../../lib/panel-context";
import { connectSocket, disconnectSocket } from "../../lib/socket";
import { Sidebar, Icons, type NavItem } from "../../components/Sidebar";
import { Spinner } from "../../components/ui";
import type { Order, Paged, SessionUser } from "../../lib/types";
import { APP_NAME } from "../../lib/config";

const NAV: Array<Omit<NavItem, "badge">> = [
  { href: "/panel", label: "Panel", icon: Icons.dashboard },
  { href: "/panel/pedidos", label: "Pedidos", icon: Icons.orders },
  { href: "/panel/menu", label: "Menú", icon: Icons.menu },
  { href: "/panel/resenas", label: "Reseñas", icon: Icons.star },
  { href: "/panel/comercio", label: "Comercio", icon: Icons.store },
];

function WsPill() {
  const { ws } = usePanel();
  const map = {
    online: { text: "En vivo", cls: "bg-emerald-100 text-emerald-700 ring-emerald-200" },
    connecting: { text: "Conectando…", cls: "bg-amber-100 text-amber-700 ring-amber-200" },
    offline: { text: "Sin conexión", cls: "bg-rose-100 text-rose-700 ring-rose-200" },
  } as const;
  const s = map[ws];
  return (
    <span
      className={`hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ring-1 ring-inset sm:inline-flex ${s.cls}`}
      title="Estado de la conexión en tiempo real"
    >
      <span
        className={`size-1.5 rounded-full ${ws === "online" ? "animate-pulse bg-emerald-500" : ws === "connecting" ? "animate-pulse bg-amber-500" : "bg-rose-500"}`}
      />
      {s.text}
    </span>
  );
}

function Shell({ user, children }: { user: SessionUser; children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { restaurants, current, select, loading } = usePanel();
  const [pending, setPending] = useState(0);
  const [drawer, setDrawer] = useState(false);

  /** Contador de pedidos pendientes (se repinta solo con los eventos en vivo). */
  const refreshPending = useCallback(async () => {
    try {
      const res = await api.get<Paged<Order>>(
        "/orders?view=MERCHANT&status=PENDING&limit=1",
      );
      setPending(res.total);
    } catch {
      /* el resto del panel muestra los errores; el contador es best-effort */
    }
  }, []);

  useEffect(() => {
    void refreshPending();
    const socket = connectSocket();
    if (!socket) return;
    const handler = () => void refreshPending();
    socket.on("order:incoming", handler);
    socket.on("order:status", handler);
    socket.on("order:payment", handler);
    return () => {
      socket.off("order:incoming", handler);
      socket.off("order:status", handler);
      socket.off("order:payment", handler);
    };
  }, [refreshPending]);

  // Cierra el cajón móvil al cambiar de página.
  useEffect(() => setDrawer(false), [pathname]);

  function logout() {
    disconnectSocket();
    session.clear();
    router.replace("/login");
  }

  const items: NavItem[] = NAV.map((n) =>
    n.href === "/panel/pedidos" ? { ...n, badge: pending } : n,
  );

  const sidebar = (
    <Sidebar
      items={items}
      onNavigate={() => setDrawer(false)}
      footer={
        <div className="rounded-xl bg-white/5 p-3">
          <p className="truncate text-xs font-semibold text-white/80">
            {user.fullName}
          </p>
          <p className="truncate text-[11px] text-white/45">{user.email}</p>
          <button
            type="button"
            onClick={logout}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-white/10 px-3 py-2 text-xs font-bold text-white transition hover:bg-rose-500/90"
          >
            {Icons.logout} Cerrar sesión
          </button>
        </div>
      }
    />
  );

  return (
    <div className="flex min-h-screen">
      {/* Sidebar fijo (escritorio) */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-ink lg:flex">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <span className="grid size-9 place-items-center rounded-xl bg-brand">
            <svg viewBox="0 0 64 64" className="size-5" aria-hidden>
              <path d="M36 10 18 36h12l-4 18 20-28H32l4-16z" fill="#141414" />
            </svg>
          </span>
          <span className="text-base font-extrabold tracking-tight text-white">Zippio</span>
          <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-brand">
            Panel
          </span>
        </div>
        {sidebar}
      </aside>

      {/* Cajón móvil */}
      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Cerrar menú"
            className="absolute inset-0 bg-ink/50 backdrop-blur-sm"
            onClick={() => setDrawer(false)}
          />
          <div className="absolute inset-y-0 left-0 flex w-64 flex-col bg-ink shadow-2xl">
            <div className="flex items-center gap-2.5 px-5 py-5">
              <span className="grid size-9 place-items-center rounded-xl bg-brand">
                <svg viewBox="0 0 64 64" className="size-5" aria-hidden>
                  <path d="M36 10 18 36h12l-4 18 20-28H32l4-16z" fill="#141414" />
                </svg>
              </span>
              <span className="text-base font-extrabold text-white">Zippio</span>
            </div>
            {sidebar}
          </div>
        </div>
      )}

      {/* Contenido */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-line bg-paper/85 backdrop-blur-md">
          <div className="flex items-center gap-3 px-4 py-3 sm:px-6">
            <button
              type="button"
              onClick={() => setDrawer(true)}
              aria-label="Abrir menú"
              className="grid size-9 place-items-center rounded-lg bg-white ring-1 ring-line lg:hidden"
            >
              ☰
            </button>

            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-ink sm:text-base">
                {loading ? "Cargando…" : (current?.name ?? APP_NAME)}
              </p>
              <p className="hidden text-xs text-muted sm:block">
                {restaurants.length > 1
                  ? `${restaurants.length} comercios`
                  : "Panel de comercio y administración"}
              </p>
            </div>

            {restaurants.length > 1 && (
              <select
                value={current?.id ?? ""}
                onChange={(e) => select(e.target.value)}
                aria-label="Seleccionar comercio"
                className="max-w-40 rounded-lg border border-line bg-white px-2.5 py-2 text-sm font-semibold text-ink outline-none focus:border-brand-deep"
              >
                {restaurants.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            )}

            <WsPill />

            <span className="hidden size-9 shrink-0 place-items-center rounded-full bg-ink text-sm font-black text-brand sm:grid">
              {user.fullName.charAt(0).toUpperCase()}
            </span>

            <button
              type="button"
              onClick={logout}
              title="Cerrar sesión"
              className="grid size-9 shrink-0 place-items-center rounded-lg bg-white text-muted ring-1 ring-line transition hover:bg-rose-50 hover:text-rose-600 lg:hidden"
            >
              {Icons.logout}
            </button>
          </div>

          {/* Barra de estado del comercio */}
          {current && (
            <div className="flex items-center gap-4 border-t border-line bg-white px-4 py-2 text-xs sm:px-6">
              <span
                className={`inline-flex items-center gap-1.5 font-bold ${current.isOpen ? "text-emerald-600" : "text-rose-600"}`}
              >
                <span className={`size-1.5 rounded-full ${current.isOpen ? "bg-emerald-500" : "bg-rose-500"}`} />
                {current.isOpen ? "Abierto" : "Cerrado"}
              </span>
              <span className="text-muted">
                {current.autoAccept ? "Acepta pedidos automáticamente" : "Confirma cada pedido"}
              </span>
              <span className="ml-auto hidden text-muted sm:inline">
                Envío {Number(current.deliveryFee).toFixed(2)} · Mín.{" "}
                {Number(current.minOrder).toFixed(2)}
              </span>
            </div>
          )}
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>

        <footer className="border-t border-line px-4 py-4 text-center text-[11px] text-muted sm:px-6">
          {APP_NAME} · v0.1.0 — los datos se actualizan en tiempo real
        </footer>
      </div>
    </div>
  );
}

export default function PanelLayout({ children }: { children: React.ReactNode }) {
  const { user, ready } = useSession();
  const router = useRouter();

  useEffect(() => {
    if (!ready) return;
    if (!user) {
      router.replace("/login");
      return;
    }
    if (user.role !== "MERCHANT" && user.role !== "ADMIN") {
      session.clear();
      router.replace("/login");
    }
  }, [ready, user, router]);

  if (!ready || !user) {
    return (
      <div className="grid min-h-screen place-items-center">
        <Spinner className="size-6 text-brand-deep" />
      </div>
    );
  }

  if (user.role !== "MERCHANT" && user.role !== "ADMIN") return null;

  return (
    <PanelProvider>
      <Shell user={user}>{children}</Shell>
    </PanelProvider>
  );
}
