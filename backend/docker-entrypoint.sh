#!/bin/sh
set -e

echo "[zippio-api] Aplicando migraciones de base de datos..."
npx prisma migrate deploy

if [ "${RUN_DB_SEED}" = "true" ]; then
  echo "[zippio-api] Sembrando datos demo (idempotente)..."
  npx prisma db seed || echo "[zippio-api] Aviso: el seed falló o ya estaba aplicado"
fi

echo "[zippio-api] Iniciando servidor NestJS en el puerto ${PORT:-3000}..."
exec node dist/main.js
