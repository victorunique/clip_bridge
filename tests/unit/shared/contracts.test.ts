import { describe, expect, it } from 'vitest';
import {
  computeExpectedPartSize,
  computeTotalParts,
  deriveTextTitle,
  isRecord,
  isValidLocatorCode,
  isValidUuid,
  LIMITS,
  parseCreateTextRequest,
  parseCreateUploadRequest,
  parseItemFilter,
  parsePageLimit,
  parseUnlockRequest,
  utf8ByteLength,
} from '../../../shared/src/index.js';

describe('contracts', () => {
  it('computes UTF-8 byte lengths accurately for ASCII, Chinese, Emoji, and CRLF', () => {
    expect(utf8ByteLength('abc')).toBe(3);
    expect(utf8ByteLength('你好')).toBe(6);
    expect(utf8ByteLength('🚀')).toBe(4);
    expect(utf8ByteLength('a\r\nb')).toBe(4);
  });

  it('validates UUID and 6-digit locator codes preserving leading zeros', () => {
    expect(isValidUuid('550e8400-e29b-41d4-a716-446655440000')).toBe(true);
    expect(isValidUuid('not-a-uuid')).toBe(false);
    expect(isValidLocatorCode('000042')).toBe(true);
    expect(isValidLocatorCode('999999')).toBe(true);
    expect(isValidLocatorCode('12345')).toBe(false);
    expect(isValidLocatorCode('1234567')).toBe(false);
    expect(isValidLocatorCode('12345a')).toBe(false);
  });

  it('derives text title from first non-empty line up to 80 code points', () => {
    expect(deriveTextTitle('hello\nworld')).toBe('hello');
    expect(deriveTextTitle('\r\n  second line')).toBe('second line');
    const longEmoji = '🚀'.repeat(90);
    expect(Array.from(deriveTextTitle(longEmoji))).toHaveLength(LIMITS.TEXT_TITLE_MAX_CHARS);
    expect(deriveTextTitle('   ')).toBe('');
  });

  it('checks plain records', () => {
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord(null)).toBe(false);
    expect(isRecord([])).toBe(false);
    expect(isRecord('str')).toBe(false);
  });

  it('parses unlock requests without trimming password', () => {
    expect(parseUnlockRequest({ password: '  secret  ', remember: true })).toEqual({
      password: '  secret  ',
      remember: true,
    });
    expect(parseUnlockRequest({ password: '', remember: false })).toBeNull();
    expect(parseUnlockRequest({ password: 'abc', remember: 'true' })).toBeNull();
    expect(parseUnlockRequest(null)).toBeNull();
  });

  it('parses create text requests with exact UTF-8 byte boundary and TTL validation', () => {
    const valid = parseCreateTextRequest({ text: 'docker compose up -d\r\n', ttlSeconds: 3600 });
    expect(valid).toEqual({
      ok: true,
      value: { text: 'docker compose up -d\r\n', ttlSeconds: 3600 },
      sizeBytes: 22,
    });

    const defaultTtl = parseCreateTextRequest({ text: '   ' });
    expect(defaultTtl).toEqual({
      ok: true,
      value: { text: '   ', ttlSeconds: LIMITS.DEFAULT_TTL_SECONDS },
      sizeBytes: 3,
    });

    const exactBoundary = parseCreateTextRequest({ text: 'a'.repeat(LIMITS.MAX_TEXT_BYTES) });
    expect(exactBoundary.ok).toBe(true);

    const overBoundary = parseCreateTextRequest({ text: 'a'.repeat(LIMITS.MAX_TEXT_BYTES + 1) });
    expect(overBoundary).toEqual({ ok: false, reason: 'too_large' });

    expect(parseCreateTextRequest({ text: '' })).toEqual({ ok: false, reason: 'invalid' });
    expect(parseCreateTextRequest({ text: 'ok', ttlSeconds: 999 })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(parseCreateTextRequest('invalid')).toEqual({ ok: false, reason: 'invalid' });
  });

  it('parses item filter and page limit safely', () => {
    expect(parseItemFilter(undefined)).toBe('all');
    expect(parseItemFilter('')).toBe('all');
    expect(parseItemFilter('all')).toBe('all');
    expect(parseItemFilter('text')).toBe('text');
    expect(parseItemFilter('image')).toBe('image');
    expect(parseItemFilter('file')).toBe('file');
    expect(parseItemFilter('video')).toBeNull();

    expect(parsePageLimit(undefined)).toBe(LIMITS.DEFAULT_PAGE_LIMIT);
    expect(parsePageLimit('1')).toBe(1);
    expect(parsePageLimit('50')).toBe(50);
    expect(parsePageLimit('0')).toBeNull();
    expect(parsePageLimit('51')).toBeNull();
    expect(parsePageLimit('10abc')).toBeNull();
  });

  it('computes total parts and expected part sizes across 0 B, 8 MiB, 8 MiB+1, and 500 MiB boundaries', () => {
    expect(computeTotalParts(0)).toBe(1);
    expect(computeExpectedPartSize(0, 1)).toBe(0);
    expect(computeExpectedPartSize(0, 2)).toBeNull();

    expect(computeTotalParts(LIMITS.PART_SIZE_BYTES)).toBe(1);
    expect(computeExpectedPartSize(LIMITS.PART_SIZE_BYTES, 1)).toBe(LIMITS.PART_SIZE_BYTES);

    expect(computeTotalParts(LIMITS.PART_SIZE_BYTES + 1)).toBe(2);
    expect(computeExpectedPartSize(LIMITS.PART_SIZE_BYTES + 1, 1)).toBe(LIMITS.PART_SIZE_BYTES);
    expect(computeExpectedPartSize(LIMITS.PART_SIZE_BYTES + 1, 2)).toBe(1);
    expect(computeExpectedPartSize(LIMITS.PART_SIZE_BYTES + 1, 0)).toBeNull();
    expect(computeExpectedPartSize(LIMITS.PART_SIZE_BYTES + 1, 3)).toBeNull();

    expect(computeTotalParts(LIMITS.MAX_FILE_BYTES)).toBe(63);
    expect(computeExpectedPartSize(LIMITS.MAX_FILE_BYTES, 63)).toBe(
      LIMITS.MAX_FILE_BYTES % LIMITS.PART_SIZE_BYTES,
    );
  });

  it('parses create upload requests with 0 B, 500 MiB, and over-limit checks', () => {
    expect(
      parseCreateUploadRequest({
        name: 'empty.bin',
        mime: 'application/octet-stream',
        sizeBytes: 0,
        ttlSeconds: 3600,
      }),
    ).toEqual({
      ok: true,
      value: {
        name: 'empty.bin',
        mime: 'application/octet-stream',
        sizeBytes: 0,
        ttlSeconds: 3600,
      },
    });

    expect(
      parseCreateUploadRequest({
        name: 'max.bin',
        sizeBytes: LIMITS.MAX_FILE_BYTES,
      }),
    ).toEqual({
      ok: true,
      value: {
        name: 'max.bin',
        mime: null,
        sizeBytes: LIMITS.MAX_FILE_BYTES,
        ttlSeconds: LIMITS.DEFAULT_TTL_SECONDS,
      },
    });

    expect(
      parseCreateUploadRequest({ name: 'too-big.bin', sizeBytes: LIMITS.MAX_FILE_BYTES + 1 }),
    ).toEqual({ ok: false, reason: 'too_large' });

    expect(parseCreateUploadRequest({ name: '', sizeBytes: 10 })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(parseCreateUploadRequest({ name: 'a.bin', sizeBytes: -1 })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(parseCreateUploadRequest({ name: 'a.bin', sizeBytes: 1.5 })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(parseCreateUploadRequest({ name: 'a.bin', mime: 123, sizeBytes: 10 })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(parseCreateUploadRequest({ name: 'a.bin', sizeBytes: 10, ttlSeconds: 123 })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(parseCreateUploadRequest(null)).toEqual({ ok: false, reason: 'invalid' });
  });
});
