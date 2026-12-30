"use client";

/**
 * WebSocket del panel (sala automática `merchant:{restId}` en el gateway).
 *
 * El servidor une a cada comercio a sus salas al conectarse, así que con abrir
 * el socket basta para recibir `order:incoming` y `order:status`.
 */
import { io, type Socket } from "socket.io-client";
import { WS_BASE } from "./config";
import { session } from "./api";

let socket: Socket | null = null;
let lastToken: string | null = null;

/** Devuelve el socket conectado (lo reconecta si el token cambió). */
export function connectSocket(): Socket | null {
  if (typeof window === "undefined") return null;
  const token = session.access;
  if (!token) return null;

  if (socket) {
    if (token !== lastToken) {
      // Token renovado: se actualiza la autenticación y se reconecta.
      socket.auth = { token };
      lastToken = token;
      if (socket.connected) socket.disconnect().connect();
    } else if (!socket.connected) {
      socket.connect();
    }
    return socket;
  }

  lastToken = token;
  socket = io(WS_BASE, {
    auth: { token },
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 800,
    reconnectionDelayMax: 8000,
    timeout: 10000,
  });
  return socket;
}

export function disconnectSocket(): void {
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
    lastToken = null;
  }
}
