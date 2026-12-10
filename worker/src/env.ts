import type { MasterVerifier } from './services/crypto.js';

export interface RateLimiterBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  DB: D1Database;
  FILES?: R2Bucket;
  ASSETS?: Fetcher;
  LOGIN_LIMITER?: RateLimiterBinding;
  MASTER_VERIFIER?: string;
  APP_ORIGIN?: string;
  AUTH_GLOBAL_MAX_ATTEMPTS?: string;
}

export interface AuthenticatedSession {
  readonly tokenHash: string;
  readonly expiresAt: number;
  readonly remember: boolean;
}

export interface AppVariables {
  requestId: string;
  now: number;
  verifier: MasterVerifier;
  session: AuthenticatedSession;
}

export interface AppBindings {
  Bindings: Env;
  Variables: AppVariables;
}

export type ClockFn = () => number;
