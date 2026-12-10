import { describe, expect, it } from 'vitest';
import { decodeCursor, encodeCursor } from '../../../worker/src/services/cursor.js';

describe('cursor service', () => {
  it('round-trips valid createdAt + UUID cursors including boundary 0 and base64url chars', () => {
    const id = '550e8400-e29b-41d4-a716-446655440000';
    const encoded = encodeCursor(1_765_000_000, id);
    expect(encoded).not.toContain('+');
    expect(encoded).not.toContain('/');
    expect(encoded).not.toContain('=');
    expect(decodeCursor(encoded)).toEqual({
      createdAt: 1_765_000_000,
      id,
    });

    const zeroEncoded = encodeCursor(0, id);
    expect(decodeCursor(zeroEncoded)).toEqual({ createdAt: 0, id });

    // Force base64url '-' and '_' replacement paths
    const urlSafeId = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
    const encodedUrlSafe = encodeCursor(999999999, urlSafeId);
    expect(decodeCursor(encodedUrlSafe)).toEqual({ createdAt: 999999999, id: urlSafeId });
  });

  it('rejects malformed cursors strictly', () => {
    const id = '550e8400-e29b-41d4-a716-446655440000';
    expect(decodeCursor('')).toBeNull();
    expect(decodeCursor('!!!invalid-base64!!!')).toBeNull();
    expect(decodeCursor('abc=')).toBeNull();
    expect(decodeCursor('a')).toBeNull();
    expect(decodeCursor(btoa('not-a-cursor'))).toBeNull();
    expect(decodeCursor(btoa(`:${id}`))).toBeNull();
    expect(decodeCursor(btoa(`-5:${id}`))).toBeNull();
    expect(decodeCursor(btoa(`123abc:${id}`))).toBeNull();
    expect(decodeCursor(btoa(`abc123:${id}`))).toBeNull();
    expect(decodeCursor(btoa(`99999999999999999999999:${id}`))).toBeNull();
    expect(decodeCursor(btoa('1765000000:not-a-uuid'))).toBeNull();
  });
});
