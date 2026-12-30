"use client";

/**
 * Sesión del panel: expone el usuario actual y se mantiene sincronizado con
 * `localStorage` (evento `zippio:session` emitido por `lib/api.ts`).
 */
import { useEffect, useState } from "react";
import { session } from "./api";
import type { SessionUser } from "./types";

export function useSession(): { user: SessionUser | null; ready: boolean } {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setUser(session.user as SessionUser | null);
    setReady(true);
    const onChange = () => setUser(session.user as SessionUser | null);
    window.addEventListener("zippio:session", onChange);
    window.addEventListener("storage", onChange);
    return () => {
      window.removeEventListener("zippio:session", onChange);
      window.removeEventListener("storage", onChange);
    };
  }, []);

  return { user, ready };
}
