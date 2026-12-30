import { Injectable, NestMiddleware } from '@nestjs/common';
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
 * En local no se activa: los servicios se levantan por separado.
 */
@Injectable()
export class CloudStaticMiddleware implements NestMiddleware {
  private chain: ((req: Request, res: Response, next: NextFunction) => void)[] | null = null;
  private dirs: Record<string, string> = {};

  private build() {
    if (this.chain) return this.chain;
    const webRoot = path.resolve(process.env.ZIPPIO_WEB_ROOT ?? path.join(process.cwd(), 'cloud'));
    const landing = path.join(webRoot, 'landing');
    const cliente = path.join(webRoot, 'web', 'cliente');
    const reparto = path.join(webRoot, 'web', 'reparto');
    const panel = path.join(webRoot, 'web', 'panel');
    this.dirs = { cliente, reparto, panel, landing };

    const opts = {
      fallthrough: true,
      index: 'index.html',
      setHeaders(res: Response, filePath: string) {
        if (/\.(html|txt|xml|webmanifest|json)$/.test(filePath)) {
          res.setHeader('Cache-Control', 'no-cache');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=3600');
        }
      },
    };

    const montar = (prefix: string, root: string) => {
      const handler = express.static(root, opts);
      return (req: Request, res: Response, next: NextFunction) => {
        if (req.url !== prefix && !req.url.startsWith(`${prefix}/`)) return next();
        const original = req.url;
        req.url = req.url.slice(prefix.length) || '/';
        handler(req, res, (err?: unknown) => {
          req.url = original;
          next(err as NextFunction);
        });
      };
    };

    const raiz = express.static(landing, opts);

    this.chain = [
      montar('/cliente', cliente),
      montar('/reparto', reparto),
      montar('/panel', panel),
      (req, res, next) => {
        // Fallback SPA para rutas internas de las apps web
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        for (const prefix of ['/cliente', '/reparto', '/panel']) {
          if (req.url === prefix || req.url.startsWith(`${prefix}/`)) {
            const index = path.join(this.dirs[prefix.slice(1)], 'index.html');
            if (fs.existsSync(index)) return res.sendFile(index);
          }
        }
        return next();
      },
      (req, res, next) => raiz(req, res, next),
      (req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        const index = path.join(landing, 'index.html');
        if (fs.existsSync(index)) return res.sendFile(index);
        return next();
      },
    ];
    return this.chain;
  }

  use(req: Request, res: Response, next: NextFunction) {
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
    let i = 0;
    const chain = this.build();
    const step = (err?: unknown) => {
      if (err) return next(err);
      if (i >= chain.length) return next();
      chain[i++](req, res, step);
    };
    step();
  }
}
