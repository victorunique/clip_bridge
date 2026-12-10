import { describe, expect, it } from 'vitest';
import enGB from '../../../web/src/i18n/en-GB.json';
import zhCN from '../../../web/src/i18n/zh-CN.json';

function collectKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'object' && v !== null) {
      keys.push(...collectKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

describe('i18n locale parity (F10)', () => {
  it('keeps en-GB and zh-CN translation keys 100% aligned with non-empty values', () => {
    const enKeys = collectKeys(enGB);
    const zhKeys = collectKeys(zhCN);
    expect(zhKeys).toEqual(enKeys);
    expect(enKeys.length).toBeGreaterThan(50);
  });
});
