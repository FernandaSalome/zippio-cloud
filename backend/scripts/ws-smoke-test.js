/*
 * Smoke test del WebSocket de Zippio.
 * Uso (con el API corriendo):  node scripts/ws-smoke-test.js
 * Valida: conexión con JWT, track:join, location:update → courier:location
 *         y expulsión de conexiones anónimas.
 */
const { io } = require('socket.io-client');

const BASE = 'http://localhost:3000';
const API = `${BASE}/api`;

async function login(email) {
  const res = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'Zippio123!' }),
  });
  if (!res.ok) throw new Error(`login ${email} -> ${res.status}`);
  return (await res.json()).accessToken;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const [tokC, tokR] = await Promise.all([
    login('cliente@zippio.app'),
    login('repartidor@zippio.app'),
  ]);

  // Último pedido del cliente (para el test usamos uno nuevo en READY no hace falta:
  // track:join y location:update solo necesitan participantes)
  const orders = await (
    await fetch(`${API}/orders?view=CLIENT`, { headers: { Authorization: `Bearer ${tokC}` } })
  ).json();
  const orderId = orders.items[0].id;
  console.log(`Pedido de prueba: ${orders.items[0].code} (${orders.items[0].status})`);

  const received = [];

  // --- Cliente: se conecta y se suscribe a la sala del pedido ---
  const client = io(`${BASE}/realtime`, {
    auth: { token: tokC },
    transports: ['websocket'],
  });
  client.on('courier:location', (p) => received.push(`cliente/ubicacion: ${p.lat},${p.lng}`));
  client.on('order:status', (p) => received.push(`cliente/estado: ${p.status}`));

  await new Promise((res, rej) => {
    client.on('connect', res);
    client.on('connect_error', rej);
    setTimeout(() => rej(new Error('timeout connect')), 5000);
  });
  console.log(`[OK] Cliente conectado: ${client.id}`);

  const joinAck = await client.emitWithAck('track:join', { orderId });
  console.log(`[OK] track:join ack = ${JSON.stringify(joinAck)}`);

  // --- Repartidor: conecta y reporta ubicación ---
  const courier = io(`${BASE}/realtime`, {
    auth: { token: tokR },
    transports: ['websocket'],
  });
  await new Promise((res, rej) => {
    courier.on('connect', res);
    courier.on('connect_error', rej);
    setTimeout(() => rej(new Error('timeout connect courier')), 5000);
  });
  console.log(`[OK] Repartidor conectado: ${courier.id}`);

  const locAck = await courier.emitWithAck('location:update', {
    orderId,
    lat: 4.66,
    lng: -74.06,
    heading: 120,
  });
  console.log(`[OK] location:update ack = ${JSON.stringify(locAck)}`);

  await sleep(800);

  // --- Negativo: conexión sin token debe ser rechazada ---
  const anon = io(`${BASE}/realtime`, { transports: ['websocket'] });
  await sleep(2000); // dejar tiempo a que el handshake y la expulsión ocurran
  const rejected = !anon.connected;
  anon.close();
  console.log(`${rejected ? '[OK]' : '[FALLO]'} Anónimo expulsado del servidor: ${rejected}`);

  console.log(`\nEventos recibidos por el cliente (${received.length}):`);
  received.forEach((r) => console.log(`  - ${r}`));

  client.close();
  courier.close();
  process.exit(received.some((r) => r.startsWith('cliente/ubicacion')) && rejected ? 0 : 1);
})().catch((err) => {
  console.error('ERROR:', err.message);
  process.exit(1);
});
