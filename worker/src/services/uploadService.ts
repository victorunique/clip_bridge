import {
  computeExpectedPartSize,
  computeTotalParts,
  LIMITS,
  type CreateUploadRequestDto,
  type CreateUploadResponseDto,
  type ErrorCode,
  type ItemDetailDto,
  type UploadPartResponseDto,
  type UploadStatusResponseDto,
} from '@clipbridge/shared';
import type { Env } from '../env.js';
import {
  findItemById,
  findItemByRequestKey,
  findTombstoneByRequestKey,
  type ItemRow,
} from '../repositories/itemRepository.js';
import {
  casUploadState,
  commitUploadReady,
  deleteUploadingItem,
  findUploadById,
  findUploadPart,
  incrementOperationBudget,
  insertUploadingItemAndUpload,
  listDoneParts,
  markPartDone,
  markUploadOpen,
  releasePartLease,
  tryAcquirePartLease,
  type UploadRow,
} from '../repositories/uploadRepository.js';
import { sha256Hex } from './crypto.js';
import { formatUtcMonth } from './quotaService.js';
import { toItemDetail, type ServiceResult } from './textItemService.js';

export type UploadServiceResult<T> =
  | { ok: true; data: T; status?: 200 | 201 | 202 | 204 }
  | { ok: false; code: ErrorCode; retryAfter?: number };

function isQuotaError(err: unknown): boolean {
  return (err instanceof Error ? err.message : String(err)).includes('CHECK constraint failed');
}

function toCreateUploadResponse(item: ItemRow, upload: UploadRow): CreateUploadResponseDto {
  return {
    uploadId: upload.id,
    itemId: item.id,
    mode: upload.mode,
    partSize: upload.part_size,
    totalParts: computeTotalParts(item.size_bytes),
    deadlineAt: upload.deadline_at,
  };
}

async function resolveIdempotentUpload(
  db: D1Database,
  requestKey: string,
  requestHash: string,
  now: number,
): Promise<UploadServiceResult<CreateUploadResponseDto> | null> {
  const existing = await findItemByRequestKey(db, requestKey);
  if (existing) {
    if (existing.request_hash !== requestHash) return { ok: false, code: 'CONFLICT' };
    const upload = await findUploadById(db, existing.id);
    return upload
      ? { ok: true, data: toCreateUploadResponse(existing, upload), status: 201 }
      : { ok: false, code: 'CONFLICT' };
  }
  const tombstone = await findTombstoneByRequestKey(db, requestKey, now);
  if (!tombstone) return null;
  return tombstone.request_hash !== requestHash
    ? { ok: false, code: 'CONFLICT' }
    : { ok: false, code: 'GONE' };
}

async function openUploadStorage(
  env: Env,
  id: string,
  objectKey: string,
  mode: 'single' | 'multipart',
  now: number,
): Promise<boolean> {
  if (mode === 'single') return markUploadOpen(env.DB, id, null, now);
  const mp = await env.FILES!.createMultipartUpload(objectKey);
  return markUploadOpen(env.DB, id, mp.uploadId, now);
}

async function insertReservationSafe(
  db: D1Database,
  record: Parameters<typeof insertUploadingItemAndUpload>[1],
): Promise<boolean> {
  try {
    await insertUploadingItemAndUpload(db, record);
    return true;
  } catch (err) {
    if (isQuotaError(err)) return false;
    throw err;
  }
}

interface ReserveParams {
  env: Env;
  input: CreateUploadRequestDto;
  requestKey: string;
  requestHash: string;
  now: number;
}

function buildReservationRecord(p: ReserveParams, id: string) {
  const mode: 'single' | 'multipart' =
    p.input.sizeBytes <= LIMITS.PART_SIZE_BYTES ? 'single' : 'multipart';
  return {
    ...p.input,
    id,
    objectKey: `objects/${id}`,
    mode,
    partSize: LIMITS.PART_SIZE_BYTES,
    now: p.now,
    deadlineAt: p.now + LIMITS.UPLOAD_DEADLINE_SECONDS,
    requestKey: p.requestKey,
    requestHash: p.requestHash,
  };
}

async function reserveAndOpenUpload(
  p: ReserveParams,
): Promise<UploadServiceResult<CreateUploadResponseDto>> {
  const rec = buildReservationRecord(p, crypto.randomUUID());
  if (!(await insertReservationSafe(p.env.DB, rec))) return { ok: false, code: 'QUOTA_EXCEEDED' };
  try {
    await openUploadStorage(p.env, rec.id, rec.objectKey, rec.mode, p.now);
  } catch {
    return { ok: false, code: 'SERVICE_UNAVAILABLE' };
  }
  const totalParts = computeTotalParts(p.input.sizeBytes);
  return {
    ok: true,
    status: 201,
    data: {
      uploadId: rec.id,
      itemId: rec.id,
      mode: rec.mode,
      partSize: rec.partSize,
      totalParts,
      deadlineAt: rec.deadlineAt,
    },
  };
}

export async function createUpload(params: {
  env: Env;
  input: CreateUploadRequestDto;
  requestKey: string;
  now: number;
}): Promise<UploadServiceResult<CreateUploadResponseDto>> {
  if (!params.env.FILES) return { ok: false, code: 'SERVICE_UNAVAILABLE' };
  const { name, mime, sizeBytes, ttlSeconds } = params.input;
  const requestHash = await sha256Hex(
    `POST:/api/uploads:${name}:${mime ?? ''}:${sizeBytes}:${ttlSeconds}`,
  );
  const prior = await resolveIdempotentUpload(
    params.env.DB,
    params.requestKey,
    requestHash,
    params.now,
  );
  if (prior) return prior;
  const withinBudget = await incrementOperationBudget(
    params.env.DB,
    formatUtcMonth(params.now),
    'A',
    LIMITS.DEFAULT_CLASS_A_LIMIT,
  );
  if (!withinBudget) return { ok: false, code: 'OPERATION_BUDGET_EXCEEDED', retryAfter: 3600 };
  return reserveAndOpenUpload({ ...params, requestHash });
}

async function readZeroBytes(
  stream: ReadableStream<Uint8Array> | null,
): Promise<Uint8Array | null> {
  if (!stream) return new Uint8Array(0);
  const reader = stream.getReader();
  const first = await reader.read();
  await reader.cancel();
  return first.done || (first.value?.byteLength ?? 0) === 0 ? new Uint8Array(0) : null;
}

async function readExactBoundedBytes(
  stream: ReadableStream<Uint8Array> | null,
  expectedSize: number,
): Promise<Uint8Array | null> {
  if (expectedSize === 0) return readZeroBytes(stream);
  if (!stream) return null;
  const reader = stream.getReader();
  const out = new Uint8Array(expectedSize);
  let offset = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    if (offset + value.byteLength > expectedSize) {
      await reader.cancel();
      return null;
    }
    out.set(value, offset);
    offset += value.byteLength;
  }
  return offset === expectedSize ? out : null;
}

async function writePartToR2(
  bucket: R2Bucket,
  upload: UploadRow,
  objectKey: string,
  partNo: number,
  bytes: Uint8Array,
): Promise<string> {
  if (upload.mode === 'single') {
    const obj = await bucket.put(objectKey, bytes);
    return obj?.etag ?? '';
  }
  const mp = bucket.resumeMultipartUpload(objectKey, upload.r2_upload_id ?? '');
  return (await mp.uploadPart(partNo, bytes)).etag;
}

async function validateUploadPartTarget(
  db: D1Database,
  uploadId: string,
  partNo: number,
  contentLength: string | undefined,
  now: number,
): Promise<
  | { ok: true; upload: UploadRow; item: ItemRow; expectedSize: number }
  | { ok: false; code: ErrorCode }
> {
  const [upload, item] = await Promise.all([
    findUploadById(db, uploadId),
    findItemById(db, uploadId),
  ]);
  if (!upload || !item || item.state !== 'uploading') return { ok: false, code: 'NOT_FOUND' };
  if (upload.deadline_at <= now) return { ok: false, code: 'GONE' };
  if (upload.state !== 'open') return { ok: false, code: 'CONFLICT' };
  const expectedSize = computeExpectedPartSize(item.size_bytes, partNo);
  if (expectedSize === null || (contentLength && Number(contentLength) !== expectedSize)) {
    return { ok: false, code: 'BAD_REQUEST' };
  }
  return { ok: true, upload, item, expectedSize };
}

async function checkBudgetOrRelease(
  db: D1Database,
  uploadId: string,
  partNo: number,
  leaseToken: string,
  now: number,
): Promise<boolean> {
  const ok = await incrementOperationBudget(
    db,
    formatUtcMonth(now),
    'A',
    LIMITS.DEFAULT_CLASS_A_LIMIT,
  );
  if (!ok) await releasePartLease(db, uploadId, partNo, leaseToken);
  return ok;
}

interface PersistPartParams {
  env: Env;
  upload: UploadRow;
  item: ItemRow;
  partNo: number;
  expectedSize: number;
  leaseToken: string;
  body: ReadableStream<Uint8Array> | null;
  now: number;
}

async function persistLeasedPart(
  p: PersistPartParams,
): Promise<UploadServiceResult<UploadPartResponseDto>> {
  const bytes = await readExactBoundedBytes(p.body, p.expectedSize);
  if (!bytes) {
    await releasePartLease(p.env.DB, p.upload.id, p.partNo, p.leaseToken);
    return { ok: false, code: 'BAD_REQUEST' };
  }
  if (!(await checkBudgetOrRelease(p.env.DB, p.upload.id, p.partNo, p.leaseToken, p.now))) {
    return { ok: false, code: 'OPERATION_BUDGET_EXCEEDED', retryAfter: 3600 };
  }
  const etag = await writePartToR2(p.env.FILES!, p.upload, `objects/${p.item.id}`, p.partNo, bytes);
  await markPartDone(p.env.DB, {
    uploadId: p.upload.id,
    partNo: p.partNo,
    leaseToken: p.leaseToken,
    etag,
    sizeBytes: p.expectedSize,
  });
  return { ok: true, data: { partNo: p.partNo, sizeBytes: p.expectedSize, etag } };
}

export interface UploadPartParams {
  env: Env;
  uploadId: string;
  partNo: number;
  body: ReadableStream<Uint8Array> | null;
  contentLength: string | undefined;
  now: number;
}

async function buildDonePartResponse(
  db: D1Database,
  uploadId: string,
  partNo: number,
  sizeBytes: number,
): Promise<UploadServiceResult<UploadPartResponseDto>> {
  const existing = await findUploadPart(db, uploadId, partNo);
  return { ok: true, data: { partNo, sizeBytes, etag: existing?.etag ?? '' } };
}

export async function uploadPart(
  p: UploadPartParams,
): Promise<UploadServiceResult<UploadPartResponseDto>> {
  if (!p.env.FILES) return { ok: false, code: 'SERVICE_UNAVAILABLE' };
  const target = await validateUploadPartTarget(
    p.env.DB,
    p.uploadId,
    p.partNo,
    p.contentLength,
    p.now,
  );
  if (!target.ok) return target;
  const leaseToken = crypto.randomUUID();
  const lease = await tryAcquirePartLease(p.env.DB, {
    uploadId: p.uploadId,
    partNo: p.partNo,
    sizeBytes: target.expectedSize,
    leaseToken,
    leaseUntil: p.now + LIMITS.PART_LEASE_SECONDS,
    now: p.now,
  });
  if (lease === 'done')
    return buildDonePartResponse(p.env.DB, p.uploadId, p.partNo, target.expectedSize);
  if (lease === 'busy') return { ok: false, code: 'CONFLICT', retryAfter: 2 };
  return persistLeasedPart({ ...p, ...target, leaseToken });
}

export async function getUploadStatus(
  db: D1Database,
  uploadId: string,
  now: number,
): Promise<ServiceResult<UploadStatusResponseDto>> {
  const upload = await findUploadById(db, uploadId);
  if (!upload) return { ok: false, code: 'NOT_FOUND' };
  if (upload.deadline_at <= now) return { ok: false, code: 'GONE' };
  const doneParts = await listDoneParts(db, uploadId);
  return {
    ok: true,
    data: {
      uploadId: upload.id,
      state: upload.state,
      doneParts: doneParts.map((p) => p.part_no),
      deadlineAt: upload.deadline_at,
    },
  };
}

async function finalizeR2AndCommit(
  env: Env,
  item: ItemRow,
  upload: UploadRow,
  doneParts: ReadonlyArray<{ part_no: number; etag: string | null }>,
  now: number,
): Promise<UploadServiceResult<ItemDetailDto>> {
  const objectKey = `objects/${item.id}`;
  if (upload.mode === 'multipart') {
    const mp = env.FILES!.resumeMultipartUpload(objectKey, upload.r2_upload_id ?? '');
    await mp.complete(doneParts.map((p) => ({ partNumber: p.part_no, etag: p.etag ?? '' })));
  }
  const head = await env.FILES!.head(objectKey);
  if (!head || head.size !== item.size_bytes) {
    await casUploadState(env.DB, upload.id, ['completing'], 'aborting', now);
    return { ok: false, code: 'SERVICE_UNAVAILABLE' };
  }
  await commitUploadReady(env.DB, item.id, now, now + item.ttl_seconds);
  const ready = await findItemById(env.DB, item.id);
  return ready ? { ok: true, data: toItemDetail(ready) } : { ok: false, code: 'INTERNAL_ERROR' };
}

export async function completeUpload(
  env: Env,
  uploadId: string,
  now: number,
): Promise<UploadServiceResult<ItemDetailDto>> {
  if (!env.FILES) return { ok: false, code: 'SERVICE_UNAVAILABLE' };
  const item = await findItemById(env.DB, uploadId);
  if (!item) return { ok: false, code: 'NOT_FOUND' };
  if (item.state === 'ready') return { ok: true, data: toItemDetail(item) };
  const upload = await findUploadById(env.DB, uploadId);
  if (!upload) return { ok: false, code: 'NOT_FOUND' };
  if (upload.deadline_at <= now) return { ok: false, code: 'GONE' };
  const doneParts = await listDoneParts(env.DB, uploadId);
  const sumBytes = doneParts.reduce((acc, p) => acc + p.size_bytes, 0);
  if (doneParts.length !== computeTotalParts(item.size_bytes) || sumBytes !== item.size_bytes) {
    return { ok: false, code: 'CONFLICT' };
  }
  if (!(await casUploadState(env.DB, uploadId, ['open'], 'completing', now))) {
    return { ok: false, code: 'CONFLICT' };
  }
  return finalizeR2AndCommit(env, item, upload, doneParts, now);
}

export async function abortAndCleanUpload(
  env: Env,
  upload: UploadRow,
  objectKey: string,
): Promise<boolean> {
  if (!env.FILES) return false;
  try {
    if (upload.mode === 'multipart' && upload.r2_upload_id) {
      await env.FILES.resumeMultipartUpload(objectKey, upload.r2_upload_id).abort();
    } else {
      await env.FILES.delete(objectKey);
    }
    if (await env.FILES.head(objectKey)) return false;
    await deleteUploadingItem(env.DB, upload.id);
    return true;
  } catch {
    return false;
  }
}

export async function cancelUpload(
  env: Env,
  uploadId: string,
  now: number,
): Promise<UploadServiceResult<null>> {
  const item = await findItemById(env.DB, uploadId);
  if (!item) return { ok: false, code: 'NOT_FOUND' };
  if (item.state === 'ready') return { ok: false, code: 'CONFLICT' };
  const upload = await findUploadById(env.DB, uploadId);
  if (!upload) return { ok: false, code: 'NOT_FOUND' };
  await casUploadState(env.DB, uploadId, ['initializing', 'open'], 'aborting', now);
  const cleaned = await abortAndCleanUpload(env, upload, `objects/${item.id}`);
  return { ok: true, data: null, status: cleaned ? 204 : 202 };
}
