export interface SessionRow {
  readonly token_hash: string;
  readonly verifier_version: string;
  readonly auth_epoch: number;
  readonly remember: number;
  readonly created_at: number;
  readonly expires_at: number;
  readonly revoked_at: number | null;
}

export interface AuthWindowRow {
  readonly attempts: number;
  readonly expires_at: number;
}

export async function getAuthEpoch(db: D1Database): Promise<number> {
  const row = await db
    .prepare('SELECT auth_epoch FROM settings WHERE id = 1')
    .first<{ auth_epoch: number }>();
  return row?.auth_epoch ?? 1;
}

export async function findActiveSession(
  db: D1Database,
  tokenHash: string,
  verifierVersion: string,
  now: number,
): Promise<SessionRow | null> {
  return db
    .prepare(
      `SELECT s.token_hash, s.verifier_version, s.auth_epoch, s.remember,
              s.created_at, s.expires_at, s.revoked_at
       FROM sessions s
       JOIN settings st ON st.id = 1
       WHERE s.token_hash = ?
         AND s.verifier_version = ?
         AND s.auth_epoch = st.auth_epoch
         AND s.revoked_at IS NULL
         AND s.expires_at > ?`,
    )
    .bind(tokenHash, verifierVersion, now)
    .first<SessionRow>();
}

export async function insertSession(
  db: D1Database,
  params: {
    tokenHash: string;
    verifierVersion: string;
    authEpoch: number;
    remember: boolean;
    createdAt: number;
    expiresAt: number;
  },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO sessions (token_hash, verifier_version, auth_epoch, remember, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      params.tokenHash,
      params.verifierVersion,
      params.authEpoch,
      params.remember ? 1 : 0,
      params.createdAt,
      params.expiresAt,
    )
    .run();
}

export async function revokeSession(db: D1Database, tokenHash: string, now: number): Promise<void> {
  await db
    .prepare('UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL')
    .bind(now, tokenHash)
    .run();
}

export async function revokeAllSessions(db: D1Database, now: number): Promise<void> {
  await db.batch([
    db.prepare('UPDATE settings SET auth_epoch = auth_epoch + 1 WHERE id = 1'),
    db.prepare('UPDATE sessions SET revoked_at = ? WHERE revoked_at IS NULL').bind(now),
  ]);
}

export async function incrementAuthWindow(
  db: D1Database,
  bucketKey: string,
  windowStart: number,
  windowSeconds: number,
): Promise<AuthWindowRow> {
  const expiresAt = windowStart + windowSeconds;
  const row = await db
    .prepare(
      `INSERT INTO auth_windows (bucket_key, window_start, attempts, expires_at)
       VALUES (?, ?, 1, ?)
       ON CONFLICT(bucket_key) DO UPDATE SET
         attempts = CASE WHEN auth_windows.expires_at <= excluded.window_start THEN 1 ELSE auth_windows.attempts + 1 END,
         window_start = CASE WHEN auth_windows.expires_at <= excluded.window_start THEN excluded.window_start ELSE auth_windows.window_start END,
         expires_at = CASE WHEN auth_windows.expires_at <= excluded.window_start THEN excluded.expires_at ELSE auth_windows.expires_at END
       RETURNING attempts, expires_at`,
    )
    .bind(bucketKey, windowStart, expiresAt)
    .first<AuthWindowRow>();
  return row ?? { attempts: 1, expires_at: expiresAt };
}
