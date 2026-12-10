import type { ItemFilter } from '@clipbridge/shared';
import type { CursorData } from '../services/cursor.js';

export interface ItemRow {
  readonly id: string;
  readonly kind: 'text' | 'file';
  readonly state: 'uploading' | 'ready' | 'deleting';
  readonly name: string | null;
  readonly mime: string | null;
  readonly text_body: string | null;
  readonly size_bytes: number;
  readonly accounting_bucket: 'reserved' | 'used' | 'text';
  readonly code: string | null;
  readonly created_at: number;
  readonly ready_at: number | null;
  readonly expires_at: number | null;
  readonly ttl_seconds: number;
  readonly request_key: string;
  readonly request_hash: string;
}

export interface TombstoneRow {
  readonly request_key: string;
  readonly request_hash: string;
  readonly result_id: string;
  readonly expires_at: number;
}

export interface QuotaRow {
  readonly file_used: number;
  readonly file_reserved: number;
  readonly text_used: number;
  readonly cap_bytes: number;
  readonly text_cap_bytes: number;
}

export interface OperationBudgetRow {
  readonly class: 'A' | 'B';
  readonly attempted: number;
  readonly limit_count: number;
}

export async function findItemByRequestKey(
  db: D1Database,
  requestKey: string,
): Promise<ItemRow | null> {
  return db.prepare('SELECT * FROM items WHERE request_key = ?').bind(requestKey).first<ItemRow>();
}

export async function findTombstoneByRequestKey(
  db: D1Database,
  requestKey: string,
  now: number,
): Promise<TombstoneRow | null> {
  return db
    .prepare('SELECT * FROM request_tombstones WHERE request_key = ? AND expires_at > ?')
    .bind(requestKey, now)
    .first<TombstoneRow>();
}

export interface InsertTextItemParams {
  id: string;
  name: string;
  textBody: string;
  sizeBytes: number;
  now: number;
  expiresAt: number;
  ttlSeconds: number;
  requestKey: string;
  requestHash: string;
}

const INSERT_TEXT_SQL = `INSERT INTO items (
  id, kind, state, name, mime, text_body, size_bytes, accounting_bucket,
  created_at, ready_at, expires_at, ttl_seconds, request_key, request_hash
) VALUES (?, 'text', 'ready', ?, 'text/plain; charset=utf-8', ?, ?, 'text', ?, ?, ?, ?, ?, ?)`;

export async function insertTextItem(db: D1Database, p: InsertTextItemParams): Promise<void> {
  await db
    .prepare(INSERT_TEXT_SQL)
    .bind(
      p.id,
      p.name,
      p.textBody,
      p.sizeBytes,
      p.now,
      p.now,
      p.expiresAt,
      p.ttlSeconds,
      p.requestKey,
      p.requestHash,
    )
    .run();
}

function buildFilterClause(filter: ItemFilter): string {
  if (filter === 'text') return "AND kind = 'text'";
  if (filter === 'file') return "AND kind = 'file'";
  if (filter === 'image') return "AND kind = 'file' AND mime LIKE 'image/%'";
  return '';
}

export async function listReadyItems(
  db: D1Database,
  params: { filter: ItemFilter; limit: number; cursor: CursorData | null; now: number },
): Promise<ItemRow[]> {
  const filterSql = buildFilterClause(params.filter);
  const cursorSql = params.cursor ? 'AND (created_at < ? OR (created_at = ? AND id < ?))' : '';
  const sql = `SELECT id, kind, state, name, mime, NULL AS text_body, size_bytes, accounting_bucket,
                      code, created_at, ready_at, expires_at, ttl_seconds, request_key, request_hash
               FROM items
               WHERE state = 'ready' AND expires_at > ? ${filterSql} ${cursorSql}
               ORDER BY created_at DESC, id DESC
               LIMIT ?`;
  const stmt = params.cursor
    ? db
        .prepare(sql)
        .bind(
          params.now,
          params.cursor.createdAt,
          params.cursor.createdAt,
          params.cursor.id,
          params.limit + 1,
        )
    : db.prepare(sql).bind(params.now, params.limit + 1);
  const res = await stmt.all<ItemRow>();
  return res.results;
}

export async function findItemById(db: D1Database, id: string): Promise<ItemRow | null> {
  return db.prepare('SELECT * FROM items WHERE id = ?').bind(id).first<ItemRow>();
}

export async function findItemByCode(db: D1Database, code: string): Promise<ItemRow | null> {
  return db.prepare('SELECT * FROM items WHERE code = ?').bind(code).first<ItemRow>();
}

export async function assignItemCode(
  db: D1Database,
  id: string,
  code: string,
  now: number,
): Promise<boolean> {
  const res = await db
    .prepare(
      `UPDATE items SET code = ?
       WHERE id = ? AND state = 'ready' AND expires_at > ? AND code IS NULL`,
    )
    .bind(code, id, now)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

export async function deleteTextItemWithTombstone(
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
    db.prepare("DELETE FROM items WHERE id = ? AND kind = 'text'").bind(item.id),
  ]);
}

export async function getQuotaRow(db: D1Database): Promise<QuotaRow> {
  const row = await db.prepare('SELECT * FROM quota WHERE id = 1').first<QuotaRow>();
  if (!row) throw new Error('Quota row missing');
  return row;
}

export async function getOperationBudgets(
  db: D1Database,
  monthUtc: string,
): Promise<OperationBudgetRow[]> {
  const res = await db
    .prepare('SELECT class, attempted, limit_count FROM operation_budget WHERE month_utc = ?')
    .bind(monthUtc)
    .all<OperationBudgetRow>();
  return res.results;
}
