import { describe, expect, it } from 'vitest';
import { generateLocatorCode } from '../../../worker/src/services/code.js';

describe('locator code generator', () => {
  it('generates 6-digit numeric strings preserving leading zeros', () => {
    for (let i = 0; i < 30; i++) {
      const code = generateLocatorCode();
      expect(code).toMatch(/^[0-9]{6}$/);
    }
  });

  it('pads values below 100000 with leading zeros and wraps modulo 1_000_000', () => {
    const fixedRng = (val: number) => (buf: Uint32Array) => {
      buf[0] = val;
      return buf;
    };
    expect(generateLocatorCode(fixedRng(0))).toBe('000000');
    expect(generateLocatorCode(fixedRng(42))).toBe('000042');
    expect(generateLocatorCode(fixedRng(1_000_042))).toBe('000042');
    expect(generateLocatorCode(fixedRng(999_999))).toBe('999999');
  });

  it('rejects biased values above REJECTION_LIMIT and retries until uniform value arrives', () => {
    const sequence = [0xffff_ffff, 4_294_000_000, 123_456];
    let idx = 0;
    const rng = (buf: Uint32Array): Uint32Array => {
      buf[0] = sequence[idx++] ?? 123_456;
      return buf;
    };
    expect(generateLocatorCode(rng)).toBe('123456');
    expect(idx).toBe(3);
  });

  it('falls back safely after 64 consecutive rejected samples', () => {
    let calls = 0;
    const alwaysHigh = (buf: Uint32Array): Uint32Array => {
      calls++;
      buf[0] = 0xffff_ffff;
      return buf;
    };
    const code = generateLocatorCode(alwaysHigh);
    expect(calls).toBe(64);
    expect(code).toBe(String(0xffff_ffff % 1_000_000).padStart(6, '0'));
  });
});
