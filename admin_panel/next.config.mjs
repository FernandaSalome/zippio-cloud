/** @type {import('next').NextConfig} */
const cloud = process.env.ZIPPIO_CLOUD === '1';

// En la nube (Render) el panel se compila como sitio estático bajo /panel
// y lo sirve el mismo servicio que la API: un solo proceso, sin servidor extra.
const localConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/config.js',
        headers: [{ key: 'Cache-Control', value: 'no-store, max-age=0' }],
      },
    ];
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

const cloudConfig = {
  output: 'export',
  basePath: '/panel',
  trailingSlash: true,
  poweredByHeader: false,
  images: { unoptimized: true },
};

export default cloud ? cloudConfig : localConfig;
