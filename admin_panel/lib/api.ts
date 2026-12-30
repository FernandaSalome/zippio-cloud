/**
 * Cliente HTTP del panel Zippio.
 *
 * - Adjunta el JWT de acceso automáticamente.
 * - Ante un 401 intenta UN refresh (con una única petición en paralelo para
 *   todo el navegador) y reintenta la original.
 * - Normaliza los errores de NestJS (`{ statusCode, message }`) en `ApiError`.
 */
import { API_BASE } from "./config";

const K_ACCESS = "zippio.panel.accessToken";
const K_REFRESH = "zippio.panel.refreshToken";
const K_USER = "zippio.panel.user";

/** Usuario guardado en localStorage (sin tokens). */
export interface StoredUser {
  id: string;
  fullName: string;
  email: string;
  role: string;
  phone?: string | null;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const session = {
  get access(): string | null {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(K_ACCESS);
  },
  get refresh(): string | null {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(K_REFRESH);
  },
  get user(): StoredUser | null {
    if (typeof window === "undefined") return null;
    const raw = window.localStorage.getItem(K_USER);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as StoredUser;
    } catch {
      return null;
    }
  },
  save(accessToken: string, refreshToken: string, user: unknown) {
    window.localStorage.setItem(K_ACCESS, accessToken);
    window.localStorage.setItem(K_REFRESH, refreshToken);
    window.localStorage.setItem(K_USER, JSON.stringify(user));
    window.dispatchEvent(new Event("zippio:session"));
  },
  clear() {
    window.localStorage.removeItem(K_ACCESS);
    window.localStorage.removeItem(K_REFRESH);
    window.localStorage.removeItem(K_USER);
    window.dispatchEvent(new Event("zippio:session"));
  },
};

/** Una sola petición de refresh compartida por todas las llamadas concurrentes. */
let refreshInFlight: Promise<string | null> | null = null;

function refreshAccessToken(): Promise<string | null> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const refreshToken = session.refresh;
      if (!refreshToken) return null;
      try {
        const res = await fetch(`${API_BASE}/auth/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refreshToken }),
        });
        if (!res.ok) {
          session.clear();
          return null;
        }
        const data = (await res.json()) as {
          accessToken: string;
          refreshToken: string;
        };
        const user = session.user;
        session.save(data.accessToken, data.refreshToken, user);
        return data.accessToken;
      } catch {
        return null;
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  /** false para llamadas anónimas (login, health). */
  auth?: boolean;
  signal?: AbortSignal;
  /** Evita el refresh automático (útil para no enredar bucles). */
  noRetry?: boolean;
}

async function parseError(res: Response): Promise<ApiError> {
  let message = `Error ${res.status}`;
  try {
    const data = (await res.json()) as { message?: string | string[] };
    if (Array.isArray(data.message)) message = data.message.join(" · ");
    else if (typeof data.message === "string" && data.message) message = data.message;
  } catch {
    /* sin cuerpo JSON */
  }
  if (res.status === 401) message = "Tu sesión expiró, vuelve a iniciar sesión.";
  if (res.status === 429) message = "Demasiados intentos. Espera unos segundos.";
  return new ApiError(res.status, message);
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, auth = true, signal, noRetry = false } = options;

  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (auth && session.access) headers["Authorization"] = `Bearer ${session.access}`;

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    signal,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (res.status === 401 && auth && !noRetry) {
    const fresh = await refreshAccessToken();
    if (fresh) {
      return request<T>(path, { ...options, noRetry: true });
    }
    session.clear();
    throw new ApiError(401, "Tu sesión expiró, vuelve a iniciar sesión.");
  }

  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return undefined as T;

  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string, options?: Omit<RequestOptions, "method" | "body">) =>
    request<T>(path, { ...options, method: "GET" }),
  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">) =>
    request<T>(path, { ...options, method: "POST", body }),
  patch: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">) =>
    request<T>(path, { ...options, method: "PATCH", body }),
  del: <T>(path: string, options?: Omit<RequestOptions, "method" | "body">) =>
    request<T>(path, { ...options, method: "DELETE" }),
};
