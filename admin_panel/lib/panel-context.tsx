"use client";

/**
 * Estado compartido del panel: restaurantes del comercio, local activo y
 * estado de la conexión en vivo.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { api } from "./api";
import type { Restaurant } from "./types";
import { connectSocket } from "./socket";

type WsStatus = "connecting" | "online" | "offline";

interface PanelContextValue {
  restaurants: Restaurant[];
  current: Restaurant | null;
  loading: boolean;
  error: string | null;
  ws: WsStatus;
  select: (id: string) => void;
  refresh: () => Promise<void>;
  /** Fusión optimista tras un PATCH (evita refetch completo). */
  patch: (patch: Partial<Restaurant>) => void;
}

const PanelContext = createContext<PanelContextValue | null>(null);

const K_RESTAURANT = "zippio.panel.restaurant";

export function PanelProvider({ children }: { children: ReactNode }) {
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ws, setWs] = useState<WsStatus>("connecting");

  const refresh = useCallback(async () => {
    try {
      setError(null);
      const items = await api.get<Restaurant[]>("/restaurants/mine");
      setRestaurants(items);
      setCurrentId((prev) => {
        if (prev && items.some((r) => r.id === prev)) return prev;
        const stored = window.localStorage.getItem(K_RESTAURANT);
        if (stored && items.some((r) => r.id === stored)) return stored;
        return items[0]?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron cargar tus comercios.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // ---------- tiempo real ----------
  useEffect(() => {
    const socket = connectSocket();
    if (!socket) {
      setWs("offline");
      return;
    }
    const onConnect = () => setWs("online");
    const onDisconnect = () => setWs("offline");
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    if (socket.connected) setWs("online");
    else setWs("connecting");
    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
    };
  }, []);

  const select = useCallback((id: string) => {
    setCurrentId(id);
    window.localStorage.setItem(K_RESTAURANT, id);
  }, []);

  const patch = useCallback(
    (p: Partial<Restaurant>) => {
      setRestaurants((prev) =>
        prev.map((r) => (r.id === currentId ? { ...r, ...p } : r)),
      );
    },
    [currentId],
  );

  const current = useMemo(
    () => restaurants.find((r) => r.id === currentId) ?? null,
    [restaurants, currentId],
  );

  const value = useMemo(
    () => ({ restaurants, current, loading, error, ws, select, refresh, patch }),
    [restaurants, current, loading, error, ws, select, refresh, patch],
  );

  return <PanelContext.Provider value={value}>{children}</PanelContext.Provider>;
}

export function usePanel(): PanelContextValue {
  const ctx = useContext(PanelContext);
  if (!ctx) throw new Error("usePanel debe usarse dentro de <PanelProvider>");
  return ctx;
}
