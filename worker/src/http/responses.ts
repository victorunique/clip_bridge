import { createErrorEnvelope, ERROR_DEFINITIONS, LIMITS, type ErrorCode } from '@clipbridge/shared';
import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { AppBindings } from '../env.js';

export const API_SECURITY_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};

export function jsonOk<T>(
  c: Context<AppBindings>,
  data: T,
  status: ContentfulStatusCode = 200,
): Response {
  return c.json({ data }, status);
}

export function jsonError(
  c: Context<AppBindings>,
  code: ErrorCode,
  overrideMessageKey?: string,
  extraHeaders?: Record<string, string>,
): Response {
  const requestId = c.get('requestId') ?? 'unknown';
  const def = ERROR_DEFINITIONS[code];
  const body = createErrorEnvelope(code, requestId, overrideMessageKey);
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      c.header(key, value);
    }
  }
  return c.json(body, def.status as ContentfulStatusCode);
}

export function buildSessionCookie(token: string, remember: boolean): string {
  const base = `${LIMITS.SESSION_COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict`;
  return remember ? `${base}; Max-Age=${LIMITS.REMEMBER_SESSION_TTL_SECONDS}` : base;
}

export function buildClearSessionCookie(): string {
  return `${LIMITS.SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

export function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      const value = part.slice(eqIdx + 1).trim();
      return value.length > 0 ? value : null;
    }
  }
  return null;
}
