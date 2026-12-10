import { Hono } from 'hono';
import type { AppBindings, ClockFn } from './env.js';
import { jsonError } from './http/responses.js';
import {
  originGuardMiddleware,
  requestContextMiddleware,
  verifierConfigMiddleware,
} from './middleware/security.js';
import { createAuthRoutes } from './routes/auth.js';
import { createItemRoutes } from './routes/items.js';
import { createQuotaRoutes } from './routes/quota.js';
import { createUploadRoutes } from './routes/uploads.js';

const defaultClock: ClockFn = () => Math.floor(Date.now() / 1000);

export function createApp(clock: ClockFn = defaultClock): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  app.use('/api/*', requestContextMiddleware(clock));
  app.use('/api/*', originGuardMiddleware);
  app.use('/api/*', verifierConfigMiddleware);

  app.route('/api/auth', createAuthRoutes());
  app.route('/api/items', createItemRoutes());
  app.route('/api/uploads', createUploadRoutes());
  app.route('/api/quota', createQuotaRoutes());

  app.all('/api/*', (c) => jsonError(c, 'NOT_FOUND'));

  app.onError((_err, c) => jsonError(c, 'INTERNAL_ERROR'));

  return app;
}
