import { isRecord } from '@clipbridge/shared';

export interface MasterVerifier {
  readonly version: string;
  readonly salt: string;
  readonly hash: string;
}

const HEX_64_REGEX = /^[0-9a-f]{64}$/;
const HEX_SALT_REGEX = /^[0-9a-f]{32,128}$/;
const ENCODER = new TextEncoder();

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    return null;
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', ENCODER.encode(input));
  return bytesToHex(new Uint8Array(digest));
}

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

export function generateRandomHex(byteLength: number): string {
  const buf = new Uint8Array(byteLength);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

function extractVerifierFields(parsed: Record<string, unknown>): MasterVerifier | null {
  const { version, salt, hash } = parsed;
  const validVersion = typeof version === 'string' && version.length > 0;
  const validSalt = typeof salt === 'string' && HEX_SALT_REGEX.test(salt);
  const validHash = typeof hash === 'string' && HEX_64_REGEX.test(hash);
  if (!validVersion || !validSalt || !validHash) return null;
  return { version, salt, hash };
}

export function parseMasterVerifier(raw: string | undefined): MasterVerifier | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? extractVerifierFields(parsed) : null;
  } catch {
    return null;
  }
}

export async function createMasterVerifier(password: string, version: string): Promise<string> {
  const salt = generateRandomHex(16);
  const hash = await sha256Hex(`${salt}:${password}`);
  return JSON.stringify({ version, salt, hash });
}

export async function verifyMasterPassword(
  password: string,
  verifier: MasterVerifier,
): Promise<boolean> {
  const expected = hexToBytes(verifier.hash);
  if (!expected) return false;
  const actualHex = await sha256Hex(`${verifier.salt}:${password}`);
  const actual = hexToBytes(actualHex);
  if (!actual) return false;
  return constantTimeEqual(actual, expected);
}
