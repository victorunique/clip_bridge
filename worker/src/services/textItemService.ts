import {
  deriveTextTitle,
  LIMITS,
  type CreateTextRequestDto,
  type ErrorCode,
  type ItemDetailDto,
  type ItemFilter,
  type ItemListResponseDto,
  type ItemSummaryDto,
} from '@clipbridge/shared';
import {
  assignItemCode,
  deleteTextItemWithTombstone,
  findItemByCode,
  findItemById,
  findItemByRequestKey,
  findTombstoneByRequestKey,
  insertTextItem,
  listReadyItems,
  type ItemRow,
} from '../repositories/itemRepository.js';
import { generateLocatorCode } from './code.js';
import { sha256Hex } from './crypto.js';
import { decodeCursor, encodeCursor } from './cursor.js';

export type ServiceResult<T> = { ok: true; data: T } | { ok: false; code: ErrorCode };

export function toItemSummary(row: ItemRow): ItemSummaryDto {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name ?? '',
    mime: row.mime,
    sizeBytes: row.size_bytes,
    createdAt: row.created_at,
    expiresAt: row.expires_at ?? row.created_at,
    code: row.code,
  };
}

export function toItemDetail(row: ItemRow): ItemDetailDto {
  const summary = toItemSummary(row);
  return row.kind === 'text' ? { ...summary, text: row.text_body ?? '' } : summary;
}

function isQuotaConstraintError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('CHECK constraint failed');
}

function isUniqueConstraintError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('UNIQUE constraint failed');
}

async function resolveExistingIdempotent(
  db: D1Database,
  requestKey: string,
  requestHash: string,
  now: number,
): Promise<ServiceResult<ItemDetailDto> | null> {
  const existing = await findItemByRequestKey(db, requestKey);
  if (existing) {
    if (existing.request_hash !== requestHash) return { ok: false, code: 'CONFLICT' };
    return { ok: true, data: toItemDetail(existing) };
  }
  const tombstone = await findTombstoneByRequestKey(db, requestKey, now);
  if (tombstone) {
    if (tombstone.request_hash !== requestHash) return { ok: false, code: 'CONFLICT' };
    return { ok: false, code: 'GONE' };
  }
  return null;
}

async function handleInsertError(
  err: unknown,
  db: D1Database,
  requestKey: string,
  requestHash: string,
  now: number,
): Promise<ServiceResult<ItemDetailDto>> {
  if (isQuotaConstraintError(err)) return { ok: false, code: 'QUOTA_EXCEEDED' };
  if (isUniqueConstraintError(err)) {
    const raced = await resolveExistingIdempotent(db, requestKey, requestHash, now);
    if (raced) return raced;
  }
  throw err;
}

async function persistTextItem(params: {
  db: D1Database;
  input: CreateTextRequestDto;
  sizeBytes: number;
  requestKey: string;
  requestHash: string;
  now: number;
}): Promise<ServiceResult<ItemDetailDto>> {
  const id = crypto.randomUUID();
  const row = {
    id,
    name: deriveTextTitle(params.input.text),
    textBody: params.input.text,
    sizeBytes: params.sizeBytes,
    now: params.now,
    expiresAt: params.now + params.input.ttlSeconds,
    ttlSeconds: params.input.ttlSeconds,
    requestKey: params.requestKey,
    requestHash: params.requestHash,
  };
  try {
    await insertTextItem(params.db, row);
  } catch (err) {
    return handleInsertError(err, params.db, params.requestKey, params.requestHash, params.now);
  }
  const created = await findItemById(params.db, id);
  return created
    ? { ok: true, data: toItemDetail(created) }
    : { ok: false, code: 'INTERNAL_ERROR' };
}

export async function createTextItem(params: {
  db: D1Database;
  input: CreateTextRequestDto;
  sizeBytes: number;
  requestKey: string;
  now: number;
}): Promise<ServiceResult<ItemDetailDto>> {
  const requestHash = await sha256Hex(
    `POST:/api/items/text:${params.input.ttlSeconds}:${params.input.text}`,
  );
  const prior = await resolveExistingIdempotent(
    params.db,
    params.requestKey,
    requestHash,
    params.now,
  );
  if (prior) return prior;
  return persistTextItem({ ...params, requestHash });
}

export async function listItems(params: {
  db: D1Database;
  filter: ItemFilter;
  limit: number;
  cursorRaw: string | undefined;
  now: number;
}): Promise<ServiceResult<ItemListResponseDto>> {
  const cursor = params.cursorRaw ? decodeCursor(params.cursorRaw) : null;
  if (params.cursorRaw && !cursor) {
    return { ok: false, code: 'BAD_REQUEST' };
  }
  const rows = await listReadyItems(params.db, {
    filter: params.filter,
    limit: params.limit,
    cursor,
    now: params.now,
  });
  const hasMore = rows.length > params.limit;
  const slice = hasMore ? rows.slice(0, params.limit) : rows;
  const last = slice[slice.length - 1];
  const nextCursor = hasMore && last ? encodeCursor(last.created_at, last.id) : null;
  return { ok: true, data: { items: slice.map(toItemSummary), nextCursor } };
}

function validateReadableItem(row: ItemRow | null, now: number): ServiceResult<ItemDetailDto> {
  if (!row || row.state !== 'ready') return { ok: false, code: 'NOT_FOUND' };
  if (row.expires_at !== null && row.expires_at <= now) return { ok: false, code: 'GONE' };
  return { ok: true, data: toItemDetail(row) };
}

export async function getItemDetail(
  db: D1Database,
  id: string,
  now: number,
): Promise<ServiceResult<ItemDetailDto>> {
  const row = await findItemById(db, id);
  return validateReadableItem(row, now);
}

export async function getItemByLocatorCode(
  db: D1Database,
  code: string,
  now: number,
): Promise<ServiceResult<ItemDetailDto>> {
  const row = await findItemByCode(db, code);
  return validateReadableItem(row, now);
}

async function tryAssignCodeOnce(
  db: D1Database,
  id: string,
  now: number,
): Promise<ServiceResult<{ code: string }> | 'retry'> {
  const candidate = generateLocatorCode();
  try {
    if (await assignItemCode(db, id, candidate, now)) {
      return { ok: true, data: { code: candidate } };
    }
    const reloaded = await findItemById(db, id);
    return reloaded?.code
      ? { ok: true, data: { code: reloaded.code } }
      : { ok: false, code: 'GONE' };
  } catch (err) {
    if (isUniqueConstraintError(err)) return 'retry';
    throw err;
  }
}

export async function generateItemCode(
  db: D1Database,
  id: string,
  now: number,
): Promise<ServiceResult<{ code: string }>> {
  const existing = await findItemById(db, id);
  const check = validateReadableItem(existing, now);
  if (!check.ok) return check;
  if (existing?.code) return { ok: true, data: { code: existing.code } };

  for (let attempt = 0; attempt < 8; attempt++) {
    const result = await tryAssignCodeOnce(db, id, now);
    if (result !== 'retry') return result;
  }
  return { ok: false, code: 'CONFLICT' };
}

export async function deleteItemById(
  db: D1Database,
  id: string,
  now: number,
): Promise<ServiceResult<null>> {
  const row = await findItemById(db, id);
  if (!row || row.state !== 'ready') return { ok: false, code: 'NOT_FOUND' };
  if (row.kind !== 'text') return { ok: false, code: 'CONFLICT' };
  await deleteTextItemWithTombstone(db, row, now + LIMITS.TOMBSTONE_TTL_SECONDS);
  return { ok: true, data: null };
}
