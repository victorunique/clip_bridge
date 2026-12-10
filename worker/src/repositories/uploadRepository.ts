import type { UploadMode, UploadState } from '@clipbridge/shared';
import type { ItemRow } from './itemRepository.js';

export interface UploadRow {
  readonly id: string;
  readonly item_id: string;
  readonly r2_upload_id: string | null;
  readonly mode: UploadMode;
  readonly state: UploadState;
  readonly deadline_at: number;
  readonly lease_token: string | null;
  readonly lease_until: number | null;
  readonly part_size: number;
  readonly updated_at: number;
}

export interface UploadPartRow {
  readonly upload_id: string;
  readonly part_no: number;
  readonly size_bytes: number;
  readonly etag: string | null;
  readonly state: 'writing' | 'done';
  readonly lease_token: string | null;
  readonly lease_until: number | null;
}

export interface CreateUploadRecordParams {
  id: string;
  name: string;
  mime: string | null;
  sizeBytes: number;
  objectKey: string;
  mode: UploadMode;
  partSize: number;
  now: number;
  deadlineAt: number;
  ttlSeconds: number;
  requestKey: string;
  requestHash: string;
}

const INSERT_FILE_ITEM_SQL = `INSERT INTO items (
  id, kind, state, name, mime, size_bytes, accounting_bucket, object_key,
  created_at, ttl_seconds, request_key, request_hash
) VALUES (?, 'file', 'uploading', ?, ?, ?, 'reserved', ?, ?, ?, ?, ?)`;

const INSERT_UPLOAD_SQL = `INSERT INTO uploads (
  id, item_id, mode, state, deadline_at, part_size, updated_at
) VALUES (?, ?, ?, 'initializing', ?, ?, ?)`;

export async function insertUploadingItemAndUpload(
  db: D1Database,
  p: CreateUploadRecordParams,
): Promise<void> {
  await db.batch([
    db
      .prepare(INSERT_FILE_ITEM_SQL)
      .bind(
        p.id,
        p.name,
        p.mime,
        p.sizeBytes,
        p.objectKey,
        p.now,
        p.ttlSeconds,
        p.requestKey,
        p.requestHash,
      ),
    db.prepare(INSERT_UPLOAD_SQL).bind(p.id, p.id, p.mode, p.deadlineAt, p.partSize, p.now),
  ]);
}

export async function findUploadById(db: D1Database, id: string): Promise<UploadRow | null> {
  return db.prepare('SELECT * FROM uploads WHERE id = ?').bind(id).first<UploadRow>();
}

export async function markUploadOpen(
  db: D1Database,
  id: string,
  r2UploadId: string | null,
  now: number,
): Promise<boolean> {
  const res = await db
    .prepare(
      `UPDATE uploads SET state = 'open', r2_upload_id = ?, updated_at = ?
       WHERE id = ? AND state = 'initializing'`,
    )
    .bind(r2UploadId, now, id)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

export async function casUploadState(
  db: D1Database,
  id: string,
  fromStates: readonly UploadState[],
  toState: UploadState,
  now: number,
): Promise<boolean> {
  const placeholders = fromStates.map(() => '?').join(', ');
  const sql = `UPDATE uploads SET state = ?, updated_at = ? WHERE id = ? AND state IN (${placeholders})`;
  const res = await db
    .prepare(sql)
    .bind(toState, now, id, ...fromStates)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

export async function findUploadPart(
  db: D1Database,
  uploadId: string,
  partNo: number,
): Promise<UploadPartRow | null> {
  return db
    .prepare('SELECT * FROM upload_parts WHERE upload_id = ? AND part_no = ?')
    .bind(uploadId, partNo)
    .first<UploadPartRow>();
}

export interface PartLeaseParams {
  uploadId: string;
  partNo: number;
  sizeBytes: number;
  leaseToken: string;
  leaseUntil: number;
  now: number;
}

async function writePartLeaseRow(
  db: D1Database,
  hasExisting: boolean,
  p: PartLeaseParams,
): Promise<boolean> {
  if (hasExisting) {
    const res = await db
      .prepare(
        `UPDATE upload_parts SET state = 'writing', lease_token = ?, lease_until = ?, size_bytes = ?
         WHERE upload_id = ? AND part_no = ? AND state = 'writing' AND (lease_until IS NULL OR lease_until <= ?)`,
      )
      .bind(p.leaseToken, p.leaseUntil, p.sizeBytes, p.uploadId, p.partNo, p.now)
      .run();
    return (res.meta.changes ?? 0) > 0;
  }
  const res = await db
    .prepare(
      `INSERT INTO upload_parts (upload_id, part_no, size_bytes, state, lease_token, lease_until)
       VALUES (?, ?, ?, 'writing', ?, ?)`,
    )
    .bind(p.uploadId, p.partNo, p.sizeBytes, p.leaseToken, p.leaseUntil)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

export async function tryAcquirePartLease(
  db: D1Database,
  params: PartLeaseParams,
): Promise<'acquired' | 'done' | 'busy'> {
  const existing = await findUploadPart(db, params.uploadId, params.partNo);
  if (existing?.state === 'done') return 'done';
  if (existing && (existing.lease_until ?? 0) > params.now) return 'busy';
  const updated = await writePartLeaseRow(db, Boolean(existing), params);
  return updated ? 'acquired' : 'busy';
}

export async function releasePartLease(
  db: D1Database,
  uploadId: string,
  partNo: number,
  leaseToken: string,
): Promise<void> {
  await db
    .prepare(
      "DELETE FROM upload_parts WHERE upload_id = ? AND part_no = ? AND lease_token = ? AND state = 'writing'",
    )
    .bind(uploadId, partNo, leaseToken)
    .run();
}

export async function markPartDone(
  db: D1Database,
  params: { uploadId: string; partNo: number; leaseToken: string; etag: string; sizeBytes: number },
): Promise<boolean> {
  const res = await db
    .prepare(
      `UPDATE upload_parts SET state = 'done', etag = ?, size_bytes = ?, lease_token = NULL, lease_until = NULL
       WHERE upload_id = ? AND part_no = ? AND lease_token = ?`,
    )
    .bind(params.etag, params.sizeBytes, params.uploadId, params.partNo, params.leaseToken)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

export async function listDoneParts(db: D1Database, uploadId: string): Promise<UploadPartRow[]> {
  const res = await db
    .prepare(
      "SELECT * FROM upload_parts WHERE upload_id = ? AND state = 'done' ORDER BY part_no ASC",
    )
    .bind(uploadId)
    .all<UploadPartRow>();
  return res.results;
}

export async function commitUploadReady(
  db: D1Database,
  id: string,
  now: number,
  expiresAt: number,
): Promise<void> {
  await db.batch([
    db
      .prepare(
        `UPDATE items SET state = 'ready', accounting_bucket = 'used', ready_at = ?, expires_at = ?
         WHERE id = ? AND state = 'uploading'`,
      )
      .bind(now, expiresAt, id),
    db.prepare('DELETE FROM uploads WHERE id = ?').bind(id),
  ]);
}

export async function markItemDeleting(db: D1Database, id: string): Promise<boolean> {
  const res = await db
    .prepare("UPDATE items SET state = 'deleting' WHERE id = ? AND state = 'ready'")
    .bind(id)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

export async function deleteFileItemWithTombstone(
  db: D1Database,
  item: Pick<ItemRow, 'id' | 'request_key' | 'request_hash'>,
  tombstoneExpiresAt: number,
): Promise<void> {
  await db.batch([
    db
      .prepare(
        `INSERT OR REPLACE INTO request_tombstones (request_key, request_hash, result_id, expires_at)
         VALUES (?, ?, ?, ?)`,
      )
      .bind(item.request_key, item.request_hash, item.id, tombstoneExpiresAt),
    db.prepare('DELETE FROM items WHERE id = ?').bind(item.id),
  ]);
}

export async function deleteUploadingItem(db: D1Database, id: string): Promise<void> {
  await db.prepare("DELETE FROM items WHERE id = ? AND state = 'uploading'").bind(id).run();
}

export async function incrementOperationBudget(
  db: D1Database,
  monthUtc: string,
  opClass: 'A' | 'B',
  limitCount: number,
): Promise<boolean> {
  const row = await db
    .prepare(
      `INSERT INTO operation_budget (month_utc, class, attempted, limit_count)
       VALUES (?, ?, 1, ?)
       ON CONFLICT(month_utc, class) DO UPDATE SET attempted = operation_budget.attempted + 1
       RETURNING attempted, limit_count`,
    )
    .bind(monthUtc, opClass, limitCount)
    .first<{ attempted: number; limit_count: number }>();
  if (!row) return false;
  return row.attempted <= row.limit_count;
}

export async function listExpiredReadyFiles(
  db: D1Database,
  now: number,
  limit: number,
): Promise<ItemRow[]> {
  const res = await db
    .prepare(
      "SELECT * FROM items WHERE kind = 'file' AND state = 'ready' AND expires_at <= ? LIMIT ?",
    )
    .bind(now, limit)
    .all<ItemRow>();
  return res.results;
}

export async function listDeletingFiles(db: D1Database, limit: number): Promise<ItemRow[]> {
  const res = await db
    .prepare("SELECT * FROM items WHERE kind = 'file' AND state = 'deleting' LIMIT ?")
    .bind(limit)
    .all<ItemRow>();
  return res.results;
}

export async function listExpiredUploads(
  db: D1Database,
  now: number,
  limit: number,
): Promise<UploadRow[]> {
  const res = await db
    .prepare("SELECT * FROM uploads WHERE deadline_at <= ? OR state = 'aborting' LIMIT ?")
    .bind(now, limit)
    .all<UploadRow>();
  return res.results;
}
