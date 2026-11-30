import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { config } from './config.js';
import { requestContextMw, errorHandler } from './http/middleware.js';
import { authRouter } from './http/routes/auth.js';
import { adminRouter } from './http/routes/admin.js';
import { tenantRouter } from './http/routes/tenant.js';
import { publicRouter } from './http/routes/public.js';
import { getDb } from './db.js';
import { jobsRepo } from './repositories/platform.js';
import { logger } from './lib/logger.js';

export function buildApp(): express.Express {
  const c = config();
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', c.TRUST_PROXY);

  const allowEmbed = c.FRAME_ANCESTORS.replace(/'/g, '') !== 'none';
  app.use(helmet({
    // modern control is CSP frame-ancestors; legacy header only when embedding is forbidden
    frameguard: allowEmbed ? false : { action: 'deny' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        fontSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        frameAncestors: [c.FRAME_ANCESTORS.replace(/'/g, '') === 'none' ? "'none'" : c.FRAME_ANCESTORS],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false,
    hsts: c.COOKIE_SECURE ? undefined : false,
  }));
  app.use(compression());
  app.use(requestContextMw);
  // raw-body routes (webhooks) parse their own bodies; everything else JSON
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/v1/public/webhooks/')) return next();
    express.json({ limit: '10mb' })(req, res, next);
  });
  app.use(cookieParser());

  // ---------- Ops endpoints ----------
  app.get('/health', (_req, res) => { res.json({ ok: true, service: 'obcrm-api', ts: new Date().toISOString() }); });
  app.get('/ready', async (_req, res) => {
    try {
      await getDb().raw('SELECT 1');
      const counts = await jobsRepo.counts();
      res.json({ ok: true, db: 'up', jobs: counts.map((j) => ({ status: j.status, count: Number(j.c) })) });
    } catch { res.status(503).json({ ok: false, db: 'down' }); }
  });
  app.get('/version', (_req, res) => { res.json({ version: '2.0.0', plan: 'v2.0' }); });

  // cron safety-net endpoint (host cron ≥15 min hits this; secret-protected)
  app.post('/api/internal/cron-net', async (req, res) => {
    if (req.headers['x-cron-secret'] !== c.CRON_NET_SECRET) { res.sendStatus(403); return; }
    const requeued = await jobsRepo.requeueStuck(10);
    const { runExpiryAlerts, enqueuePollers } = await import('./workers/scheduler.js');
    const alerts = await runExpiryAlerts();
    await enqueuePollers();
    res.json({ ok: true, requeued, alerts });
  });

  // ---------- API ----------
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/admin', adminRouter);
  app.use('/api/v1/public', publicRouter);
  app.use('/api/v1', tenantRouter);
  app.use('/api', (_req, res) => { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Unknown API endpoint' } }); });

  // ---------- SPA ----------
  const dist = resolve(process.cwd(), c.WEB_DIST);
  if (existsSync(dist)) {
    // The HTML shell + auto-update guard must NEVER be cached, so a deployed fix
    // reaches the browser on the next load without anyone clearing their cache.
    const noStore = (res: express.Response) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    };
    app.use(express.static(dist, {
      index: false, maxAge: '1h',
      setHeaders: (res, path) => { if (path.endsWith('.html') || path.endsWith('auto-update.js')) noStore(res); },
    }));
    // Build fingerprint for the client auto-update guard (reads the live dist shell).
    app.get('/version.json', (_req, res) => {
      noStore(res);
      try {
        const html = readFileSync(join(dist, 'index.html'), 'utf8');
        const m = html.match(/\/assets\/index-[^"']+\.js/);
        res.json({ entry: m ? m[0] : null });
      } catch { res.json({ entry: null }); }
    });
    app.get('*', (_req, res) => { noStore(res); res.sendFile(join(dist, 'index.html')); });
    logger.info({ dist }, 'serving SPA');
  } else {
    app.get('/', (_req, res) => { res.type('text').send('OnlineBanoCRM API is running. Web build not found — run npm run build -w web.'); });
  }

  app.use(errorHandler);
  return app;
}
