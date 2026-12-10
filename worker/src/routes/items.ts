import {
  isValidLocatorCode,
  isValidUuid,
  parseCreateTextRequest,
  parseItemFilter,
  parsePageLimit,
} from '@clipbridge/shared';
import { Hono, type Context } from 'hono';
import type { AppBindings } from '../env.js';
import { jsonError, jsonOk } from '../http/responses.js';
import { requireSessionMiddleware } from '../middleware/auth.js';
import { requireJsonContentType } from '../middleware/security.js';
import { findItemById } from '../repositories/itemRepository.js';
import { handleDownloadItemFile } from '../services/downloadService.js';
import { deleteFileItem } from '../services/fileDeleteService.js';
import { handlePreviewItemImage } from '../services/previewService.js';
import {
  createTextItem,
  deleteItemById,
  generateItemCode,
  getItemByLocatorCode,
  getItemDetail,
  listItems,
} from '../services/textItemService.js';

async function parseJsonSafe(c: Context<AppBindings>): Promise<unknown | null> {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
}

async function handleListItems(c: Context<AppBindings>): Promise<Response> {
  const filter = parseItemFilter(c.req.query('kind'));
  const limit = parsePageLimit(c.req.query('limit'));
  if (!filter || !limit) return jsonError(c, 'BAD_REQUEST');
  const result = await listItems({
    db: c.env.DB,
    filter,
    limit,
    cursorRaw: c.req.query('cursor'),
    now: c.get('now'),
  });
  return result.ok ? jsonOk(c, result.data) : jsonError(c, result.code);
}

async function handleCreateText(c: Context<AppBindings>): Promise<Response> {
  const idempotencyKey = c.req.header('Idempotency-Key') ?? '';
  if (!isValidUuid(idempotencyKey)) return jsonError(c, 'BAD_REQUEST');
  const parsed = parseCreateTextRequest(await parseJsonSafe(c));
  if (!parsed.ok) {
    return parsed.reason === 'too_large'
      ? jsonError(c, 'PAYLOAD_TOO_LARGE', 'errors.textTooLarge')
      : jsonError(c, 'BAD_REQUEST');
  }
  const result = await createTextItem({
    db: c.env.DB,
    input: parsed.value,
    sizeBytes: parsed.sizeBytes,
    requestKey: idempotencyKey,
    now: c.get('now'),
  });
  return result.ok ? jsonOk(c, result.data, 201) : jsonError(c, result.code);
}

async function handleByCode(c: Context<AppBindings>): Promise<Response> {
  const code = c.req.param('code');
  if (!isValidLocatorCode(code)) return jsonError(c, 'BAD_REQUEST');
  const result = await getItemByLocatorCode(c.env.DB, code, c.get('now'));
  return result.ok ? jsonOk(c, result.data) : jsonError(c, result.code);
}

async function handleGetItem(c: Context<AppBindings>): Promise<Response> {
  const id = c.req.param('id');
  if (!isValidUuid(id)) return jsonError(c, 'BAD_REQUEST');
  const result = await getItemDetail(c.env.DB, id, c.get('now'));
  return result.ok ? jsonOk(c, result.data) : jsonError(c, result.code);
}

async function handleGenerateCode(c: Context<AppBindings>): Promise<Response> {
  const id = c.req.param('id');
  if (!isValidUuid(id)) return jsonError(c, 'BAD_REQUEST');
  const result = await generateItemCode(c.env.DB, id, c.get('now'));
  return result.ok ? jsonOk(c, result.data) : jsonError(c, result.code);
}

async function handleDeleteItem(c: Context<AppBindings>): Promise<Response> {
  const id = c.req.param('id');
  if (!isValidUuid(id)) return jsonError(c, 'BAD_REQUEST');
  const existing = await findItemById(c.env.DB, id);
  if (!existing || existing.state !== 'ready') return jsonError(c, 'NOT_FOUND');
  if (existing.kind === 'file') {
    const { status } = await deleteFileItem(c.env, existing, c.get('now'));
    return c.body(null, status);
  }
  const result = await deleteItemById(c.env.DB, id, c.get('now'));
  return result.ok ? c.body(null, 204) : jsonError(c, result.code);
}

async function handleFileDownload(c: Context<AppBindings>): Promise<Response> {
  const id = c.req.param('id');
  if (!isValidUuid(id)) return jsonError(c, 'BAD_REQUEST');
  return handleDownloadItemFile(c);
}

async function handleFilePreview(c: Context<AppBindings>): Promise<Response> {
  const id = c.req.param('id');
  if (!isValidUuid(id)) return jsonError(c, 'BAD_REQUEST');
  return handlePreviewItemImage(c);
}

export function createItemRoutes(): Hono<AppBindings> {
  const items = new Hono<AppBindings>();
  items.use('*', requireSessionMiddleware);
  items.get('/', handleListItems);
  items.post('/text', requireJsonContentType, handleCreateText);
  items.get('/by-code/:code', handleByCode);
  items.get('/:id/file', handleFileDownload);
  items.get('/:id/preview', handleFilePreview);
  items.get('/:id', handleGetItem);
  items.post('/:id/code', handleGenerateCode);
  items.delete('/:id', handleDeleteItem);
  return items;
}
