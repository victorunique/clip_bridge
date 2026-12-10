import { Hono } from 'hono';
import type { AppBindings } from '../env.js';
import { jsonOk } from '../http/responses.js';
import { requireSessionMiddleware } from '../middleware/auth.js';
import { getQuotaSummary } from '../services/quotaService.js';

export function createQuotaRoutes(): Hono<AppBindings> {
  const quota = new Hono<AppBindings>();
  quota.use('*', requireSessionMiddleware);

  quota.get('/', async (c) => {
    const summary = await getQuotaSummary(c.env.DB, c.get('now'));
    return jsonOk(c, summary);
  });

  return quota;
}
