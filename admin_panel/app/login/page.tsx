"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ApiError, api, session } from "../../lib/api";
import { useSession } from "../../lib/session";
import { Button, Field, Spinner, inputClass } from "../../components/ui";
import { APP_NAME } from "../../lib/config";

const DEMO = [
  { role: "Comercio", email: "restaurante@zippio.app" },
  { role: "Admin", email: "admin@zippio.app" },
];

export default function LoginPage() {
  const router = useRouter();
  const { user, ready } = useSession();
  const [email, setEmail] = useState("restaurante@zippio.app");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Next 16 no permite `new Date()` durante el prerender: se calcula al montar.
  const [year, setYear] = useState("2026");

  useEffect(() => {
    setYear(String(new Date().getFullYear()));
  }, []);

  useEffect(() => {
    if (ready && user) router.replace("/panel");
  }, [ready, user, router]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.post<{
        user: { id: string; fullName: string; email: string; role: string };
        accessToken: string;
        refreshToken: string;
      }>("/auth/login", { email: email.trim(), password }, { auth: false });

      if (res.user.role !== "MERCHANT" && res.user.role !== "ADMIN") {
        setError(
          `Esta cuenta es de ${res.user.role === "CLIENT" ? "cliente" : "repartidor"}. ` +
            "El panel es para comercios y administradores.",
        );
        return;
      }

      session.save(res.accessToken, res.refreshToken, res.user);
      router.replace("/panel");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "No se pudo conectar con el servidor.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      {/* ---------- Marca ---------- */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-ink p-12 text-white lg:flex">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-40 -top-56 size-[560px] rounded-full"
          style={{ background: "radial-gradient(circle, rgba(255,193,7,.28), transparent 65%)" }}
        />
        <div className="relative flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-xl bg-brand">
            <svg viewBox="0 0 64 64" className="size-6" aria-hidden>
              <path d="M36 10 18 36h12l-4 18 20-28H32l4-16z" fill="#141414" />
            </svg>
          </span>
          <span className="text-xl font-extrabold tracking-tight">Zippio</span>
          <span className="ml-2 rounded-full border border-brand/40 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-brand">
            Panel
          </span>
        </div>

        <div className="relative max-w-md">
          <h1 className="text-4xl font-extrabold leading-[1.1] tracking-tight">
            Tus pedidos, tu menú y tus ventas, <span className="text-brand">en un solo lugar</span>.
          </h1>
          <p className="mt-4 text-white/70">
            Acepta pedidos en vivo, gestiona tu catálogo y mide tu rendimiento día a día.
          </p>
          <ul className="mt-8 space-y-3 text-sm text-white/80">
            {[
              "Pedidos entrantes en tiempo real, sin recargar",
              "Menú e inventario con disponibilidad al instante",
              "Ventas, ticket medio y productos más vendidos",
            ].map((t) => (
              <li key={t} className="flex items-start gap-3">
                <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-brand text-[11px] font-black text-ink">
                  ✓
                </span>
                {t}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-white/45">
          © {year} Zippio · Plataforma on-demand
        </p>
      </div>

      {/* ---------- Formulario ---------- */}
      <div className="flex items-center justify-center bg-paper px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <span className="grid size-10 place-items-center rounded-xl bg-ink">
              <svg viewBox="0 0 64 64" className="size-5" aria-hidden>
                <path d="M36 10 18 36h12l-4 18 20-28H32l4-16z" fill="#FFC107" />
              </svg>
            </span>
            <span className="text-lg font-extrabold">Zippio Panel</span>
          </div>

          <h2 className="text-2xl font-extrabold tracking-tight">Inicia sesión</h2>
          <p className="mt-1 text-sm text-muted">
            Acceso para comercios y administradores de {APP_NAME}.
          </p>

          <form onSubmit={onSubmit} className="mt-7 space-y-4">
            <Field label="Correo electrónico">
              <input
                type="email"
                required
                autoComplete="username"
                className={inputClass}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu@comercio.com"
              />
            </Field>

            <Field label="Contraseña">
              <input
                type="password"
                required
                autoComplete="current-password"
                className={inputClass}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
            </Field>

            {error && (
              <p
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm font-medium text-rose-800"
              >
                {error}
              </p>
            )}

            <Button type="submit" className="w-full py-3" disabled={loading}>
              {loading ? (
                <>
                  <Spinner className="size-4" /> Entrando…
                </>
              ) : (
                "Entrar al panel"
              )}
            </Button>
          </form>

          <div className="mt-6 rounded-2xl border border-line bg-white p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted">
              Cuentas de prueba
            </p>
            <ul className="mt-2 space-y-1.5 text-sm">
              {DEMO.map((d) => (
                <li key={d.email} className="flex items-center justify-between gap-2">
                  <span className="text-muted">{d.role}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setEmail(d.email);
                      setPassword("Zippio123!");
                    }}
                    className="rounded-md px-2 py-1 font-mono text-[12px] text-ink underline decoration-line underline-offset-2 transition hover:bg-brand/25"
                  >
                    {d.email}
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted">Contraseña: Zippio123!</p>
          </div>
        </div>
      </div>
    </div>
  );
}
