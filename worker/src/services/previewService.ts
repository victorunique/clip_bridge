import { LIMITS } from '@clipbridge/shared';
import type { Context } from 'hono';
import type { AppBindings } from '../env.js';
import { API_SECURITY_HEADERS, jsonError } from '../http/responses.js';
import { findItemById, type ItemRow } from '../repositories/itemRepository.js';
import { incrementOperationBudget } from '../repositories/uploadRepository.js';
import { inspectSafeBitmap } from './imageInspection.js';
import { formatUtcMonth } from './quotaService.js';

const HEADER_PROBE_BYTES = 65_536;

async function readStreamUpTo(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    const take = Math.min(value.byteLength, maxBytes - total);
    if (take > 0) {
      chunks.push(value.subarray(0, take));
      total += take;
    }
    if (total >= maxBytes) {
      await reader.cancel();
      break;
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const ch of chunks) {
    merged.set(ch, offset);
    offset += ch.byteLength;
  }
  return merged;
}

async function resolvePreviewCandidate(
  c: Context<AppBindings>,
): Promise<{ ok: true; item: ItemRow } | { ok: false; response: Response }> {
  if (!c.env.FILES) return { ok: false, response: jsonError(c, 'SERVICE_UNAVAILABLE') };
  const item = await findItemById(c.env.DB, c.req.param('id'));
  if (!item || item.kind !== 'file' || item.state !== 'ready') {
    return { ok: false, response: jsonError(c, 'NOT_FOUND') };
  }
  if (item.expires_at !== null && item.expires_at <= c.get('now')) {
    return { ok: false, response: jsonError(c, 'GONE') };
  }
  if (item.size_bytes <= 0 || item.size_bytes > LIMITS.MAX_PREVIEW_BYTES) {
    return { ok: false, response: jsonError(c, 'UNSUPPORTED_MEDIA_TYPE') };
  }
  return { ok: true, item };
}

export async function handlePreviewItemImage(c: Context<AppBindings>): Promise<Response> {
  const resolved = await resolvePreviewCandidate(c);
  if (!resolved.ok) return resolved.response;

  const withinBudget = await incrementOperationBudget(
    c.env.DB,
    formatUtcMonth(c.get('now')),
    'B',
    LIMITS.DEFAULT_CLASS_B_LIMIT,
  );
  if (!withinBudget) {
    return jsonError(c, 'OPERATION_BUDGET_EXCEEDED', undefined, { 'Retry-After': '3600' });
  }

  const objectKey = `objects/${resolved.item.id}`;
  const probeObj = await c.env.FILES!.get(objectKey, {
    range: { offset: 0, length: Math.min(HEADER_PROBE_BYTES, resolved.item.size_bytes) },
  });
  if (!probeObj) return jsonError(c, 'NOT_FOUND');

  const headerBytes = await readStreamUpTo(probeObj.body, HEADER_PROBE_BYTES);
  const inspected = inspectSafeBitmap(headerBytes, resolved.item.size_bytes);
  if (!inspected) return jsonError(c, 'UNSUPPORTED_MEDIA_TYPE');

  const fullObj = await c.env.FILES!.get(objectKey);
  if (!fullObj) return jsonError(c, 'NOT_FOUND');
  const headers = new Headers(API_SECURITY_HEADERS);
  headers.set('Content-Type', inspected.mime);
  headers.set('Content-Length', String(resolved.item.size_bytes));
  return new Response(fullObj.body, { status: 200, headers });
}
