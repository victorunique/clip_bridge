import { LIMITS, parseUnlockRequest } from '@clipbridge/shared';
import { Hono, type Context } from 'hono';
import type { AppBindings } from '../env.js';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  jsonError,
  jsonOk,
} from '../http/responses.js';
import { requireSessionMiddleware } from '../middleware/auth.js';
import { requireJsonContentType } from '../middleware/security.js';
import {
  logoutCurrentSession,
  revokeAllUserSessions,
  unlockWithPassword,
} from '../services/authService.js';

async function readBoundedJson(c: Context<AppBindings>, maxBytes: number): Promise<unknown | null> {
  const raw = await c.req.text();
  if (new TextEncoder().encode(raw).byteLength > maxBytes) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function handleUnlock(c: Context<AppBindings>): Promise<Response> {
  const body = await readBoundedJson(c, LIMITS.MAX_UNLOCK_BODY_BYTES);
  const parsed = parseUnlockRequest(body);
  if (!parsed) return jsonError(c, 'BAD_REQUEST');

  const result = await unlockWithPassword({
    env: c.env,
    verifier: c.get('verifier'),
    password: parsed.password,
    remember: parsed.remember,
    clientKey: c.req.header('CF-Connecting-IP') ?? 'local',
    now: c.get('now'),
  });
  if (!result.ok) {
    const headers = result.retryAfter ? { 'Retry-After': String(result.retryAfter) } : undefined;
    return jsonError(c, result.code, undefined, headers);
  }
  c.header('Set-Cookie', buildSessionCookie(result.token, result.remember));
  return jsonOk(c, { expiresAt: result.expiresAt, remember: result.remember });
}

export function createAuthRoutes(): Hono<AppBindings> {
  const auth = new Hono<AppBindings>();
  auth.post('/unlock', requireJsonContentType, handleUnlock);
  auth.get('/session', requireSessionMiddleware, (c) => {
    const { expiresAt, remember } = c.get('session');
    return jsonOk(c, { expiresAt, remember });
  });
  auth.post('/logout', requireSessionMiddleware, async (c) => {
    await logoutCurrentSession(c.env.DB, c.get('session').tokenHash, c.get('now'));
    c.header('Set-Cookie', buildClearSessionCookie());
    return c.body(null, 204);
  });
  auth.post('/revoke-all', requireSessionMiddleware, async (c) => {
    await revokeAllUserSessions(c.env.DB, c.get('now'));
    c.header('Set-Cookie', buildClearSessionCookie());
    return c.body(null, 204);
  });
  return auth;
}
