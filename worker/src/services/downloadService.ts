import { LIMITS } from '@clipbridge/shared';
import type { Context } from 'hono';
import type { AppBindings } from '../env.js';
import { API_SECURITY_HEADERS, jsonError } from '../http/responses.js';
import { findItemById, type ItemRow } from '../repositories/itemRepository.js';
import { incrementOperationBudget } from '../repositories/uploadRepository.js';
import { formatUtcMonth } from './quotaService.js';
import { buildContentDisposition, parseSingleRange, type ParsedRange } from './range.js';

function buildDownloadHeaders(
  filename: string,
  contentLength: number,
  contentRange?: string,
): Headers {
  const headers = new Headers(API_SECURITY_HEADERS);
  headers.set('Content-Type', 'application/octet-stream');
  headers.set('Content-Disposition', buildContentDisposition(filename));
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Content-Length', String(contentLength));
  if (contentRange) headers.set('Content-Range', contentRange);
  return headers;
}

async function resolveDownloadableItem(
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
  return { ok: true, item };
}

async function streamObjectResponse(
  c: Context<AppBindings>,
  item: ItemRow,
  range: Exclude<ParsedRange, { kind: 'unsatisfiable' }>,
): Promise<Response> {
  const opts =
    range.kind === 'single' ? { range: { offset: range.start, length: range.length } } : undefined;
  const obj = await c.env.FILES!.get(`objects/${item.id}`, opts);
  if (!obj) return jsonError(c, 'NOT_FOUND');
  if (range.kind === 'single') {
    const cr = `bytes ${range.start}-${range.end}/${item.size_bytes}`;
    return new Response(obj.body, {
      status: 206,
      headers: buildDownloadHeaders(item.name ?? item.id, range.length, cr),
    });
  }
  return new Response(obj.body, {
    status: 200,
    headers: buildDownloadHeaders(item.name ?? item.id, item.size_bytes),
  });
}

export async function handleDownloadItemFile(c: Context<AppBindings>): Promise<Response> {
  const resolved = await resolveDownloadableItem(c);
  if (!resolved.ok) return resolved.response;
  const parsedRange = parseSingleRange(c.req.header('Range'), resolved.item.size_bytes);
  if (parsedRange.kind === 'unsatisfiable') {
    return jsonError(c, 'RANGE_NOT_SATISFIABLE', undefined, {
      'Content-Range': `bytes */${resolved.item.size_bytes}`,
    });
  }
  const withinBudget = await incrementOperationBudget(
    c.env.DB,
    formatUtcMonth(c.get('now')),
    'B',
    LIMITS.DEFAULT_CLASS_B_LIMIT,
  );
  if (!withinBudget) {
    return jsonError(c, 'OPERATION_BUDGET_EXCEEDED', undefined, { 'Retry-After': '3600' });
  }
  return streamObjectResponse(c, resolved.item, parsedRange);
}
