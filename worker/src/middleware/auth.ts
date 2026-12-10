import { LIMITS } from '@clipbridge/shared';
import type { MiddlewareHandler } from 'hono';
import type { AppBindings } from '../env.js';
import { jsonError, parseCookieValue } from '../http/responses.js';
import { findActiveSession } from '../repositories/authRepository.js';
import { sha256Hex } from '../services/crypto.js';

export const requireSessionMiddleware: MiddlewareHandler<AppBindings> = async (c, next) => {
  const rawToken = parseCookieValue(c.req.header('Cookie'), LIMITS.SESSION_COOKIE_NAME);
  if (!rawToken) {
    return jsonError(c, 'UNAUTHORISED');
  }
  const verifier = c.get('verifier');
  const now = c.get('now');
  const tokenHash = await sha256Hex(rawToken);
  const session = await findActiveSession(c.env.DB, tokenHash, verifier.version, now);
  if (!session) {
    return jsonError(c, 'UNAUTHORISED');
  }
  c.set('session', {
    tokenHash: session.token_hash,
    expiresAt: session.expires_at,
    remember: session.remember === 1,
  });
  await next();
};
