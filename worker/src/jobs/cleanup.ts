import { LIMITS } from '@clipbridge/shared';
import type { Env } from '../env.js';
import {
  listDeletingFiles,
  listExpiredReadyFiles,
  listExpiredUploads,
  markItemDeleting,
} from '../repositories/uploadRepository.js';
import { deleteR2ObjectAndFinalize } from '../services/fileDeleteService.js';
import { abortAndCleanUpload } from '../services/uploadService.js';

export interface CleanupStats {
  readonly filesCleaned: number;
  readonly uploadsCleaned: number;
}

async function cleanupExpiredRecords(db: D1Database, now: number): Promise<void> {
  await db.batch([
    db
      .prepare(
        'DELETE FROM sessions WHERE rowid IN (SELECT rowid FROM sessions WHERE expires_at <= ? LIMIT 50)',
      )
      .bind(now),
    db
      .prepare(
        'DELETE FROM auth_windows WHERE rowid IN (SELECT rowid FROM auth_windows WHERE expires_at <= ? LIMIT 50)',
      )
      .bind(now),
    db
      .prepare(
        'DELETE FROM request_tombstones WHERE rowid IN (SELECT rowid FROM request_tombstones WHERE expires_at <= ? LIMIT 50)',
      )
      .bind(now),
    db
      .prepare(
        "DELETE FROM items WHERE rowid IN (SELECT rowid FROM items WHERE kind = 'text' AND expires_at <= ? LIMIT 20)",
      )
      .bind(now),
  ]);
}

async function cleanupFiles(env: Env, now: number, limit: number): Promise<number> {
  let cleaned = 0;
  const expiredFiles = await listExpiredReadyFiles(env.DB, now, limit);
  for (const item of expiredFiles) {
    await markItemDeleting(env.DB, item.id);
    if (await deleteR2ObjectAndFinalize(env, item, now)) cleaned++;
  }
  const deletingFiles = await listDeletingFiles(env.DB, limit);
  for (const item of deletingFiles) {
    if (await deleteR2ObjectAndFinalize(env, item, now)) cleaned++;
  }
  return cleaned;
}

async function cleanupUploads(env: Env, now: number, limit: number): Promise<number> {
  let cleaned = 0;
  const stale = await listExpiredUploads(env.DB, now, limit);
  for (const upload of stale) {
    if (await abortAndCleanUpload(env, upload, `objects/${upload.item_id}`)) cleaned++;
  }
  return cleaned;
}

export async function runCleanupBatch(env: Env, now: number): Promise<CleanupStats> {
  await cleanupExpiredRecords(env.DB, now);
  const filesCleaned = await cleanupFiles(env, now, LIMITS.CLEANUP_BATCH_SIZE);
  const uploadsCleaned = await cleanupUploads(env, now, LIMITS.CLEANUP_BATCH_SIZE);
  return { filesCleaned, uploadsCleaned };
}
