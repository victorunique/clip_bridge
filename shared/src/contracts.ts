import { isAllowedTtl, LIMITS, type AllowedTtlSeconds } from './limits.js';

export type ItemKind = 'text' | 'file';
export type ItemFilter = 'all' | 'text' | 'image' | 'file';
export type UploadMode = 'single' | 'multipart';
export type UploadState = 'initializing' | 'open' | 'completing' | 'aborting';

export interface CreateUploadRequestDto {
  readonly name: string;
  readonly mime: string | null;
  readonly sizeBytes: number;
  readonly ttlSeconds: AllowedTtlSeconds;
}

export interface CreateUploadResponseDto {
  readonly uploadId: string;
  readonly itemId: string;
  readonly mode: UploadMode;
  readonly partSize: number;
  readonly totalParts: number;
  readonly deadlineAt: number;
}

export interface UploadPartResponseDto {
  readonly partNo: number;
  readonly sizeBytes: number;
  readonly etag: string;
}

export interface UploadStatusResponseDto {
  readonly uploadId: string;
  readonly state: UploadState;
  readonly doneParts: readonly number[];
  readonly deadlineAt: number;
}

export interface SessionInfoDto {
  readonly expiresAt: number;
  readonly remember: boolean;
}

export interface UnlockRequestDto {
  readonly password: string;
  readonly remember: boolean;
}

export interface ItemSummaryDto {
  readonly id: string;
  readonly kind: ItemKind;
  readonly name: string;
  readonly mime: string | null;
  readonly sizeBytes: number;
  readonly createdAt: number;
  readonly expiresAt: number;
  readonly code: string | null;
}

export interface ItemDetailDto extends ItemSummaryDto {
  readonly text?: string;
}

export interface ItemListResponseDto {
  readonly items: readonly ItemSummaryDto[];
  readonly nextCursor: string | null;
}

export interface CreateTextRequestDto {
  readonly text: string;
  readonly ttlSeconds: AllowedTtlSeconds;
}

export interface GenerateCodeResponseDto {
  readonly code: string;
}

export interface OperationBudgetDto {
  readonly monthUtc: string;
  readonly classAAttempted: number;
  readonly classALimit: number;
  readonly classBAttempted: number;
  readonly classBLimit: number;
}

export interface QuotaResponseDto {
  readonly fileUsed: number;
  readonly fileReserved: number;
  readonly fileCap: number;
  readonly textUsed: number;
  readonly textCap: number;
  readonly operationBudget: OperationBudgetDto;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCATOR_CODE_REGEX = /^[0-9]{6}$/;
const TEXT_ENCODER = new TextEncoder();

export function utf8ByteLength(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

export function isValidLocatorCode(value: string): boolean {
  return LOCATOR_CODE_REGEX.test(value);
}

export function deriveTextTitle(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const chars = Array.from(firstLine.trim() || text.trim());
  return chars.slice(0, LIMITS.TEXT_TITLE_MAX_CHARS).join('');
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseUnlockRequest(body: unknown): UnlockRequestDto | null {
  if (!isRecord(body)) return null;
  if (typeof body.password !== 'string' || body.password.length === 0) return null;
  if (typeof body.remember !== 'boolean') return null;
  return { password: body.password, remember: body.remember };
}

export function parseCreateTextRequest(
  body: unknown,
):
  | { ok: true; value: CreateTextRequestDto; sizeBytes: number }
  | { ok: false; reason: 'invalid' | 'too_large' } {
  if (!isRecord(body)) return { ok: false, reason: 'invalid' };
  if (typeof body.text !== 'string' || body.text.length === 0) {
    return { ok: false, reason: 'invalid' };
  }
  const ttl = body.ttlSeconds === undefined ? LIMITS.DEFAULT_TTL_SECONDS : body.ttlSeconds;
  if (!isAllowedTtl(ttl)) return { ok: false, reason: 'invalid' };
  const sizeBytes = utf8ByteLength(body.text);
  if (sizeBytes > LIMITS.MAX_TEXT_BYTES) return { ok: false, reason: 'too_large' };
  return { ok: true, value: { text: body.text, ttlSeconds: ttl }, sizeBytes };
}

export function parseItemFilter(value: string | null | undefined): ItemFilter | null {
  if (!value || value === 'all') return 'all';
  if (value === 'text' || value === 'image' || value === 'file') return value;
  return null;
}

export function parsePageLimit(value: string | null | undefined): number | null {
  if (!value) return LIMITS.DEFAULT_PAGE_LIMIT;
  if (!/^[0-9]+$/.test(value)) return null;
  const parsed = Number(value);
  if (parsed < LIMITS.MIN_PAGE_LIMIT || parsed > LIMITS.MAX_PAGE_LIMIT) return null;
  return parsed;
}

export function computeTotalParts(sizeBytes: number): number {
  if (sizeBytes <= 0) return 1;
  return Math.ceil(sizeBytes / LIMITS.PART_SIZE_BYTES);
}

export function computeExpectedPartSize(sizeBytes: number, partNo: number): number | null {
  const totalParts = computeTotalParts(sizeBytes);
  if (!Number.isInteger(partNo) || partNo < 1 || partNo > totalParts) return null;
  if (sizeBytes === 0) return 0;
  if (partNo < totalParts) return LIMITS.PART_SIZE_BYTES;
  const remainder = sizeBytes % LIMITS.PART_SIZE_BYTES;
  return remainder === 0 ? LIMITS.PART_SIZE_BYTES : remainder;
}

function parseOptionalMime(value: unknown): string | null | undefined {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > LIMITS.MAX_MIME_CHARS) return undefined;
  return value.trim() || null;
}

function validateUploadSize(
  raw: unknown,
): { ok: true; sizeBytes: number } | { ok: false; reason: 'invalid' | 'too_large' } {
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0) {
    return { ok: false, reason: 'invalid' };
  }
  return raw > LIMITS.MAX_FILE_BYTES
    ? { ok: false, reason: 'too_large' }
    : { ok: true, sizeBytes: raw };
}

export function parseCreateUploadRequest(
  body: unknown,
): { ok: true; value: CreateUploadRequestDto } | { ok: false; reason: 'invalid' | 'too_large' } {
  if (!isRecord(body)) return { ok: false, reason: 'invalid' };
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const mime = parseOptionalMime(body.mime);
  const ttl = body.ttlSeconds === undefined ? LIMITS.DEFAULT_TTL_SECONDS : body.ttlSeconds;
  const invalidMeta =
    name.length === 0 ||
    name.length > LIMITS.MAX_FILENAME_CHARS ||
    mime === undefined ||
    !isAllowedTtl(ttl);
  if (invalidMeta) return { ok: false, reason: 'invalid' };
  const sizeCheck = validateUploadSize(body.sizeBytes);
  if (!sizeCheck.ok) return sizeCheck;
  return { ok: true, value: { name, mime, sizeBytes: sizeCheck.sizeBytes, ttlSeconds: ttl } };
}
