#!/bin/sh
set -e

API="${ZIPPIO_API_BASE_URL:-$NEXT_PUBLIC_API_BASE}"
API_SAFE=$(printf '%s' "$API" | sed 's/\\/\\\\/g; s/"/\\"/g')

mkdir -p /app/public
cat > /app/public/config.js <<EOF
// Generado al arrancar el contenedor (ZIPPIO_API_BASE_URL).
window.__ZIPPIO_API_BASE__ = "${API_SAFE}";
EOF

echo "[zippio-panel] Iniciando Next.js en el puerto ${PORT:-3000} (API: ${API:-mismo-origen /api})"
exec node server.js
