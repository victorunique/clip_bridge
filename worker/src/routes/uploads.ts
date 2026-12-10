import { isValidUuid, parseCreateUploadRequest } from '@clipbridge/shared';
import { Hono, type Context } from 'hono';
import type { AppBindings } from '../env.js';
import { jsonError, jsonOk } from '../http/responses.js';
import { requireSessionMiddleware } from '../middleware/auth.js';
import { requireJsonContentType } from '../middleware/security.js';
import {
  cancelUpload,
  completeUpload,
  getUploadStatus,
  createUpload,
  uploadPart,
  type UploadServiceResult,
} from '../services/uploadService.js';

function respondUploadResult<T>(
  c: Context<AppBindings>,
  result: UploadServiceResult<T>,
  defaultStatus: 200 | 201 = 200,
): Response {
  if (!result.ok) {
    const headers = result.retryAfter ? { 'Retry-After': String(result.retryAfter) } : undefined;
    return jsonError(c, result.code, undefined, headers);
  }
  if (result.status === 204) return c.body(null, 204);
  if (result.status === 202) return c.body(null, 202);
  return jsonOk(c, result.data, result.status ?? defaultStatus);
}

async function handleCreateUpload(c: Context<AppBindings>): Promise<Response> {
  const idempotencyKey = c.req.header('Idempotency-Key') ?? '';
  if (!isValidUuid(idempotencyKey)) return jsonError(c, 'BAD_REQUEST');
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return jsonError(c, 'BAD_REQUEST');
  }
  const parsed = parseCreateUploadRequest(raw);
  if (!parsed.ok) {
    return parsed.reason === 'too_large'
      ? jsonError(c, 'PAYLOAD_TOO_LARGE', 'errors.fileTooLarge')
      : jsonError(c, 'BAD_REQUEST');
  }
  const result = await createUpload({
    env: c.env,
    input: parsed.value,
    requestKey: idempotencyKey,
    now: c.get('now'),
  });
  return respondUploadResult(c, result, 201);
}

async function handleUploadPart(c: Context<AppBindings>): Promise<Response> {
  const ct = (c.req.header('Content-Type') ?? '').toLowerCase();
  if (!ct.startsWith('application/octet-stream')) return jsonError(c, 'BAD_REQUEST');
  const id = c.req.param('id');
  const partRaw = c.req.param('n');
  if (!isValidUuid(id) || !/^[0-9]+$/.test(partRaw)) return jsonError(c, 'BAD_REQUEST');
  const result = await uploadPart({
    env: c.env,
    uploadId: id,
    partNo: Number(partRaw),
    body: c.req.raw.body,
    contentLength: c.req.header('Content-Length'),
    now: c.get('now'),
  });
  return respondUploadResult(c, result);
}

async function handleGetUpload(c: Context<AppBindings>): Promise<Response> {
  const id = c.req.param('id');
  if (!isValidUuid(id)) return jsonError(c, 'BAD_REQUEST');
  const result = await getUploadStatus(c.env.DB, id, c.get('now'));
  return result.ok ? jsonOk(c, result.data) : jsonError(c, result.code);
}

async function handleCompleteUpload(c: Context<AppBindings>): Promise<Response> {
  const id = c.req.param('id');
  if (!isValidUuid(id)) return jsonError(c, 'BAD_REQUEST');
  const result = await completeUpload(c.env, id, c.get('now'));
  return respondUploadResult(c, result);
}

async function handleCancelUpload(c: Context<AppBindings>): Promise<Response> {
  const id = c.req.param('id');
  if (!isValidUuid(id)) return jsonError(c, 'BAD_REQUEST');
  const result = await cancelUpload(c.env, id, c.get('now'));
  return respondUploadResult(c, result);
}

export function createUploadRoutes(): Hono<AppBindings> {
  const uploads = new Hono<AppBindings>();
  uploads.use('*', requireSessionMiddleware);
  uploads.post('/', requireJsonContentType, handleCreateUpload);
  uploads.get('/:id', handleGetUpload);
  uploads.put('/:id/parts/:n', handleUploadPart);
  uploads.post('/:id/complete', requireJsonContentType, handleCompleteUpload);
  uploads.delete('/:id', handleCancelUpload);
  return uploads;
}
