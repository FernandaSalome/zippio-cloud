#!/usr/bin/env bash
# Zippio — build para Render (un solo servicio: API + landing + APK + webs + panel)
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
echo "==> Backend (NestJS + Prisma)"
cd "$ROOT/backend"
npm ci --include=dev --no-audit --no-fund
npx prisma generate
npm run build

echo "==> Panel (Next.js export estatico bajo /panel)"
cd "$ROOT/admin_panel"
npm ci --include=dev --no-audit --no-fund
ZIPPIO_CLOUD=1 npm run build

echo "==> Armando carpeta cloud/"
cd "$ROOT"
rm -rf cloud/landing cloud/web
mkdir -p cloud/landing/downloads cloud/web

# Landing (sin serve.js: lo sirve Nest en /)
cp -R landing/. cloud/landing/
rm -f cloud/landing/serve.js

# APKs: se descargan del repo de publicacion para no inflar este repositorio
if command -v curl >/dev/null 2>&1; then
  for apk in Zippio-Cliente.apk Zippio-Repartidor.apk; do
    echo "==> Descargando $apk"
    curl -fsSL --retry 2 --max-time 300 \
      "https://raw.githubusercontent.com/FernandaSalome/zippio/main/downloads/$apk" \
      -o "cloud/landing/downloads/$apk" || true
  done
fi
# Si no se pudo descargar, usar copia local si existe
for apk in Zippio-Cliente.apk Zippio-Repartidor.apk; do
  if [ ! -s "cloud/landing/downloads/$apk" ] && [ -f "landing/downloads/$apk" ]; then
    cp "landing/downloads/$apk" "cloud/landing/downloads/$apk"
  fi
done

# Apps Flutter web
mkdir -p cloud/web/cliente cloud/web/reparto cloud/web/panel
cp -R deploy/sites/cliente/. cloud/web/cliente/
cp -R deploy/sites/reparto/. cloud/web/reparto/
sed -i 's|<base href="/">|<base href="/cliente/">|' cloud/web/cliente/index.html
sed -i 's|<base href="/">|<base href="/reparto/">|' cloud/web/reparto/index.html

# Panel estatico (basePath /panel; su _next vive en out/_next)
cp -R admin_panel/out/. cloud/web/panel/

echo "==> Build listo"
du -sh cloud/landing cloud/web
