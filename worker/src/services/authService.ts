import { LIMITS, type ErrorCode } from '@clipbridge/shared';
import type { Env } from '../env.js';
import {
  getAuthEpoch,
  incrementAuthWindow,
  insertSession,
  revokeAllSessions,
  revokeSession,
} from '../repositories/authRepository.js';
import {
  generateRandomHex,
  sha256Hex,
  verifyMasterPassword,
  type MasterVerifier,
} from './crypto.js';

export type UnlockResult =
  | { ok: true; token: string; expiresAt: number; remember: boolean }
  | { ok: false; code: ErrorCode; retryAfter?: number };

function resolveMaxAuthAttempts(raw: string | undefined): number {
  return raw && /^[0-9]+$/.test(raw) ? Number(raw) : LIMITS.AUTH_GLOBAL_MAX_ATTEMPTS;
}

export async function unlockWithPassword(params: {
  env: Env;
  verifier: MasterVerifier;
  password: string;
  remember: boolean;
  clientKey: string;
  now: number;
}): Promise<UnlockResult> {
  if (params.env.LOGIN_LIMITER) {
    const edge = await params.env.LOGIN_LIMITER.limit({ key: params.clientKey });
    if (!edge.success) return { ok: false, code: 'RATE_LIMITED', retryAfter: 60 };
  }
  const window = await incrementAuthWindow(
    params.env.DB,
    'global',
    params.now,
    LIMITS.AUTH_GLOBAL_WINDOW_SECONDS,
  );
  if (window.attempts > resolveMaxAuthAttempts(params.env.AUTH_GLOBAL_MAX_ATTEMPTS)) {
    return {
      ok: false,
      code: 'RATE_LIMITED',
      retryAfter: Math.max(1, window.expires_at - params.now),
    };
  }
  if (!(await verifyMasterPassword(params.password, params.verifier))) {
    return { ok: false, code: 'AUTH_FAILED' };
  }
  return issueSession(params.env.DB, params.verifier.version, params.remember, params.now);
}

async function issueSession(
  db: D1Database,
  verifierVersion: string,
  remember: boolean,
  now: number,
): Promise<UnlockResult> {
  const token = generateRandomHex(32);
  const tokenHash = await sha256Hex(token);
  const authEpoch = await getAuthEpoch(db);
  const ttl = remember ? LIMITS.REMEMBER_SESSION_TTL_SECONDS : LIMITS.SESSION_TTL_SECONDS;
  const expiresAt = now + ttl;
  await insertSession(db, {
    tokenHash,
    verifierVersion,
    authEpoch,
    remember,
    createdAt: now,
    expiresAt,
  });
  return { ok: true, token, expiresAt, remember };
}

export async function logoutCurrentSession(
  db: D1Database,
  tokenHash: string,
  now: number,
): Promise<void> {
  await revokeSession(db, tokenHash, now);
}

export async function revokeAllUserSessions(db: D1Database, now: number): Promise<void> {
  await revokeAllSessions(db, now);
}
