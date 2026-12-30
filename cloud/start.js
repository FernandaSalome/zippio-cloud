// Arranque del servicio unico de Zippio en Render:
// 1) aplica migraciones de Prisma a la BD publica (Neon)
// 2) levanta NestJS (API + static de landing/APK/webs/panel) en process.env.PORT
const { spawnSync } = require('child_process');
const path = require('path');

const root = path.resolve(__dirname, '..');
const backend = path.join(root, 'backend');
const prismaBin = path.join(backend, 'node_modules', '.bin', 'prisma');

console.log('[zippio] Aplicando migraciones de base de datos...');
const migrate = spawnSync(prismaBin, ['migrate', 'deploy', '--schema', path.join(backend, 'prisma', 'schema.prisma')], {
  cwd: backend,
  stdio: 'inherit',
  env: process.env,
});
if (migrate.error) {
  console.error('[zippio] No se pudo ejecutar Prisma:', migrate.error.message);
  process.exit(1);
}
if (migrate.status !== 0) {
  console.error('[zippio] Las migraciones fallaron con codigo', migrate.status);
  process.exit(migrate.status || 1);
}

process.env.ZIPPIO_CLOUD = '1';
process.env.ZIPPIO_WEB_ROOT = path.join(root, 'cloud');
console.log('[zippio] Levantando API + sitio web...');
require(path.join(backend, 'dist', 'main'));
