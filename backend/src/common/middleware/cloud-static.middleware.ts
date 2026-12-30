import { NextFunction, Request, Response } from 'express';
import * as express from 'express';
import * as path from 'path';
import * as fs from 'fs';

/**
 * En Render (ZIPPIO_CLOUD=1) un único servicio Node sirve toda la plataforma:
 *   /             -> landing + descarga de APK
 *   /cliente/     -> App Cliente (Flutter web)
 *   /reparto/     -> App Repartidor (Flutter web)
 *   /panel/       -> Panel Comercio/Admin (Next.js export)
 *   /api, /docs, /realtime, /socket.io -> API NestJS (rutas normales)
 *
 * Se registra con app.use(...) en main.ts ANTES del router de Nest (sin ruta
 * de montaje, para que Express no recorte req.url ni lo condicione al prefijo
 * global /api). En local no se activa: los servicios se levantan por separado.
 */
export function createCloudStaticHandler() {
  const webRoot = path.resolve(process.env.ZIPPIO_WEB_ROOT ?? path.join(process.cwd(), 'cloud'));
  const landing = path.join(webRoot, 'landing');
  const dirs: Record<string, string> = {
    '/cliente': path.join(webRoot, 'web', 'cliente'),
    '/reparto': path.join(webRoot, 'web', 'reparto'),
    '/panel': path.join(webRoot, 'web', 'panel'),
  };

  const opts = {
    fallthrough: true,
    index: 'index.html',
    setHeaders(res: Response, filePath: string) {
      if (/\.(html|txt|xml|webmanifest|json|js)$/.test(filePath)) {
        res.setHeader('Cache-Control', 'no-cache');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=3600');
      }
    },
  };

  const raiz = express.static(landing, opts);
  const montados = Object.entries(dirs).map(([prefix, root]) => ({
    prefix,
    handler: express.static(root, opts),
  }));

  return (req: Request, res: Response, next: NextFunction) => {
    if (process.env.ZIPPIO_CLOUD !== '1') return next();
    const url = req.url.split('?')[0];
    if (
      url === '/api' ||
      url.startsWith('/api/') ||
      url === '/docs' ||
      url.startsWith('/docs/') ||
      url === '/realtime' ||
      url.startsWith('/realtime/') ||
      url.startsWith('/socket.io')
    ) {
      return next();
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') return next();

    for (const { prefix, handler } of montados) {
      if (url === prefix || url.startsWith(`${prefix}/`)) {
        const original = req.url;
        req.url = req.url.slice(prefix.length) || '/';
        return handler(req, res, (err?: unknown) => {
          req.url = original;
          if (err) return next(err);
          // Fallback SPA para rutas internas de las apps web
          const index = path.join(dirs[prefix], 'index.html');
          if (fs.existsSync(index)) return res.sendFile(index);
          return next();
        });
      }
    }

    return raiz(req, res, (err?: unknown) => {
      if (err) return next(err);
      const index = path.join(landing, 'index.html');
      if (fs.existsSync(index)) return res.sendFile(index);
      return next();
    });
  };
}
