import { LIMITS } from '@clipbridge/shared';

const RANGE = 1_000_000;
const MAX_UINT32 = 0x1_0000_0000;
const REJECTION_LIMIT = MAX_UINT32 - (MAX_UINT32 % RANGE);

type Uint32Rng = (buf: Uint32Array) => Uint32Array;

export function generateLocatorCode(rng?: Uint32Rng): string {
  const fill = rng ?? ((buf: Uint32Array) => crypto.getRandomValues(buf));
  const buf = new Uint32Array(1);
  // Bounded rejection sampling eliminates modulo bias for uniform 000000-999999 distribution.
  for (let attempt = 0; attempt < 64; attempt++) {
    fill(buf);
    const value = buf[0] ?? 0;
    if (value < REJECTION_LIMIT) {
      return String(value % RANGE).padStart(LIMITS.LOCATOR_CODE_LENGTH, '0');
    }
  }
  return String((buf[0] ?? 0) % RANGE).padStart(LIMITS.LOCATOR_CODE_LENGTH, '0');
}
