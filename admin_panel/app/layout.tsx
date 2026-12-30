import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ToastProvider } from "../lib/toast";
import { APP_NAME } from "../lib/config";

export const metadata: Metadata = {
  title: {
    default: `${APP_NAME} · Comercio y administración`,
    template: `%s · ${APP_NAME}`,
  },
  description:
    "Panel de comercio y administración de Zippio: pedidos en vivo, menú, ventas y reseñas.",
  applicationName: APP_NAME,
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#FFC107",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <head>
        {/* Configuración de runtime (la escribe el entrypoint del contenedor). */}
        <script src="/config.js" />
      </head>
      <body className="min-h-full bg-paper text-ink antialiased">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
