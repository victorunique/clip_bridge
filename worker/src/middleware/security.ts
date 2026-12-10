import type { MiddlewareHandler } from 'hono';
import type { AppBindings, ClockFn } from '../env.js';
import { API_SECURITY_HEADERS, jsonError } from '../http/responses.js';
import { parseMasterVerifier } from '../services/crypto.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function requestContextMiddleware(clock: ClockFn): MiddlewareHandler<AppBindings> {
  return async (c, next) => {
    const requestId = crypto.randomUUID();
    c.set('requestId', requestId);
    c.set('now', clock());
    await next();
    for (const [header, value] of Object.entries(API_SECURITY_HEADERS)) {
      c.header(header, value);
    }
    c.header('X-Request-Id', requestId);
  };
}

export const originGuardMiddleware: MiddlewareHandler<AppBindings> = async (c, next) => {
  if (!MUTATING_METHODS.has(c.req.method)) {
    await next();
    return;
  }
  const expectedOrigin = c.env.APP_ORIGIN;
  if (!expectedOrigin) {
    return jsonError(c, 'SERVICE_UNAVAILABLE');
  }
  const actualOrigin = c.req.header('Origin');
  if (!actualOrigin || actualOrigin !== expectedOrigin) {
    return jsonError(c, 'INVALID_ORIGIN');
  }
  await next();
};

export const verifierConfigMiddleware: MiddlewareHandler<AppBindings> = async (c, next) => {
  const verifier = parseMasterVerifier(c.env.MASTER_VERIFIER);
  if (!verifier) {
    return jsonError(c, 'SERVICE_UNAVAILABLE');
  }
  c.set('verifier', verifier);
  await next();
};

export const requireJsonContentType: MiddlewareHandler<AppBindings> = async (c, next) => {
  const ct = c.req.header('Content-Type') ?? '';
  if (!ct.toLowerCase().startsWith('application/json')) {
    return jsonError(c, 'BAD_REQUEST');
  }
  await next();
};
