/**
 * Prueba de tiempo real del panel Zippio.
 *
 * Entra como comercio, conecta el WebSocket igual que el panel y escucha
 * eventos durante 25 s. Ejecuta en paralelo un pedido nuevo con el cliente:
 *
 *   node scripts/ws-check.mjs
 *
 * Sale con código 0 si recibió `order:incoming`.
 */
import { io } from "socket.io-client";

const API = process.env.API_BASE ?? "http://localhost:3000";

const res = await fetch(`${API}/api/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    email: "restaurante@zippio.app",
    password: "Zippio123!",
  }),
});
if (!res.ok) throw new Error(`login falló: ${res.status}`);
const { accessToken } = await res.json();

const socket = io(`${API}/realtime`, {
  auth: { token: accessToken },
  transports: ["websocket"],
});

let incoming = 0;
socket.on("connect", () => console.log(`[ws] conectado como comercio (${socket.id})`));
socket.on("connect_error", (err) => console.log(`[ws] error: ${err.message}`));
socket.on("order:incoming", (payload) => {
  incoming += 1;
  console.log(`[ws] order:incoming → ${JSON.stringify(payload)}`);
});
socket.on("order:status", (payload) =>
  console.log(`[ws] order:status → ${JSON.stringify(payload)}`),
);

console.log("[ws] escuchando 25 s… crea un pedido con el cliente ahora");
setTimeout(() => {
  console.log(`[ws] fin · order:incoming recibidos = ${incoming}`);
  socket.close();
  process.exit(incoming > 0 ? 0 : 1);
}, 25_000);
