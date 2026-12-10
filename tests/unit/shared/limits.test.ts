import { describe, expect, it } from 'vitest';
import { ALLOWED_TTL_SECONDS, isAllowedTtl, LIMITS } from '../../../shared/src/limits.js';

describe('limits', () => {
  it('defines immutable product boundaries', () => {
    expect(LIMITS.MAX_TEXT_BYTES).toBe(262_144);
    expect(LIMITS.MAX_FILE_BYTES).toBe(524_288_000);
    expect(LIMITS.PART_SIZE_BYTES).toBe(8_388_608);
    expect(LIMITS.MAX_UPLOAD_PARTS).toBe(63);
    expect(LIMITS.DEFAULT_TTL_SECONDS).toBe(86_400);
    expect(LIMITS.TTL_7D_SECONDS).toBe(604_800);
    expect(LIMITS.SESSION_COOKIE_NAME).toBe('__Host-clipbridge_session');
    expect(ALLOWED_TTL_SECONDS).toEqual([3600, 86_400, 604_800]);
  });

  it('validates allowed TTL seconds strictly', () => {
    expect(isAllowedTtl(3600)).toBe(true);
    expect(isAllowedTtl(86_400)).toBe(true);
    expect(isAllowedTtl(604_800)).toBe(true);
    expect(isAllowedTtl(0)).toBe(false);
    expect(isAllowedTtl(3601)).toBe(false);
    expect(isAllowedTtl(86_400.5)).toBe(false);
    expect(isAllowedTtl('86400')).toBe(false);
    expect(isAllowedTtl(null)).toBe(false);
    expect(isAllowedTtl(undefined)).toBe(false);
  });
});
