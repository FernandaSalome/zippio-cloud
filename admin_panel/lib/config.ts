/**
 * Configuración del Panel Comercio/Admin de Zippio.
 *
 * Prioridad para encontrar el API:
 *  1. `window.__ZIPPIO_API_BASE__` → lo inyecta `/config.js` en tiempo de ejecución
 *     (el contenedor lo genera con la variable ZIPPIO_API_BASE_URL; no requiere recompilar).
 *  2. `NEXT_PUBLIC_API_BASE` (`.env.local`) → override fijo al compilar.
 *  3. Automático:
 *     - localhost / red local → http://<host>:3000/api
 *     - dominio público HTTPS → <origen>/api (el proxy HTTPS lo envía al API)
 */
declare global {
  interface Window {
    __ZIPPIO_API_BASE__?: string;
  }
}

function limpiarUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

function esHostLocal(hostname: string): boolean {
  if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1") return true;
  if (hostname.startsWith("10.") || hostname.startsWith("192.168.")) return true;
  const match = /^172\.(\d+)\./.exec(hostname);
  if (match) {
    const octeto = Number(match[1]);
    return octeto >= 16 && octeto <= 31;
  }
  return false;
}

function detectarBase(): string {
  if (typeof window !== "undefined") {
    const runtime = window.__ZIPPIO_API_BASE__;
    if (runtime && runtime.trim().length > 0) return limpiarUrl(runtime);
  }
  const env = process.env.NEXT_PUBLIC_API_BASE;
  if (env && env.trim().length > 0) return limpiarUrl(env);
  if (typeof window !== "undefined" && window.location?.hostname) {
    const { protocol, hostname, origin } = window.location;
    if (protocol === "https:" || !esHostLocal(hostname)) {
      return `${origin}/api`;
    }
    return `http://${hostname}:3000/api`;
  }
  return "http://localhost:3000/api";
}

export const API_BASE = detectarBase();

/** URL de WebSocket (misma base, sin /api, con ws:// o wss://). */
export const WS_BASE = `${API_BASE.replace(/\/api\/?$/, "").replace(/^http/, "ws")}/realtime`;

export const APP_NAME = "Zippio Panel";
export const APP_VERSION = "0.2.0";
