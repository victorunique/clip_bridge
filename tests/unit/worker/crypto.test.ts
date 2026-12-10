import { describe, expect, it } from 'vitest';
import {
  bytesToHex,
  constantTimeEqual,
  createMasterVerifier,
  generateRandomHex,
  hexToBytes,
  parseMasterVerifier,
  sha256Hex,
  verifyMasterPassword,
} from '../../../worker/src/services/crypto.js';

describe('crypto service', () => {
  it('converts bytes to hex and hex to bytes with strict validation', () => {
    const bytes = new Uint8Array([0, 15, 16, 255]);
    expect(bytesToHex(bytes)).toBe('000f10ff');
    expect(hexToBytes('000f10ff')).toEqual(bytes);
    expect(hexToBytes('000F10FF')).toEqual(bytes);
    expect(hexToBytes('')).toBeNull();
    expect(hexToBytes('abc')).toBeNull();
    expect(hexToBytes('zz')).toBeNull();
    expect(hexToBytes('00g1')).toBeNull();
  });

  it('computes SHA-256 hex digest deterministically', async () => {
    const hash = await sha256Hex('abc');
    expect(hash).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(await sha256Hex('abcd')).not.toBe(hash);
  });

  it('compares byte arrays in constant time across all positions and lengths', () => {
    const base = new Uint8Array([1, 2, 3, 4]);
    expect(constantTimeEqual(base, new Uint8Array([1, 2, 3, 4]))).toBe(true);
    expect(constantTimeEqual(base, new Uint8Array([0, 2, 3, 4]))).toBe(false);
    expect(constantTimeEqual(base, new Uint8Array([1, 9, 3, 4]))).toBe(false);
    expect(constantTimeEqual(base, new Uint8Array([1, 2, 3, 5]))).toBe(false);
    expect(constantTimeEqual(base, new Uint8Array([1, 2, 3]))).toBe(false);
    expect(constantTimeEqual(new Uint8Array([]), new Uint8Array([]))).toBe(true);
  });

  it('creates, parses, and verifies MASTER_VERIFIER without trimming password', async () => {
    const password = '  high-entropy-password-192bit  ';
    const rawVerifier = await createMasterVerifier(password, 'v1');
    const parsed = parseMasterVerifier(rawVerifier);
    expect(parsed).not.toBeNull();
    expect(parsed?.version).toBe('v1');
    expect(parsed?.salt).toMatch(/^[0-9a-f]{32}$/);
    expect(parsed?.hash).toMatch(/^[0-9a-f]{64}$/);

    expect(await verifyMasterPassword(password, parsed!)).toBe(true);
    expect(await verifyMasterPassword(password.trim(), parsed!)).toBe(false);
    expect(await verifyMasterPassword('wrong', parsed!)).toBe(false);
    expect(await verifyMasterPassword(password, { ...parsed!, hash: 'invalid' })).toBe(false);
  });

  it('rejects malformed MASTER_VERIFIER configurations (fail closed)', () => {
    const validSalt32 = 'a'.repeat(32);
    const validSalt128 = 'b'.repeat(128);
    const validHash = 'c'.repeat(64);
    expect(
      parseMasterVerifier(JSON.stringify({ version: 'v1', salt: validSalt32, hash: validHash })),
    ).not.toBeNull();
    expect(
      parseMasterVerifier(JSON.stringify({ version: 'v1', salt: validSalt128, hash: validHash })),
    ).not.toBeNull();

    expect(parseMasterVerifier(undefined)).toBeNull();
    expect(parseMasterVerifier('')).toBeNull();
    expect(parseMasterVerifier('not-json')).toBeNull();
    expect(parseMasterVerifier('[]')).toBeNull();
    expect(
      parseMasterVerifier(JSON.stringify({ version: '', salt: validSalt32, hash: validHash })),
    ).toBeNull();
    expect(
      parseMasterVerifier(JSON.stringify({ version: 1, salt: validSalt32, hash: validHash })),
    ).toBeNull();
    expect(
      parseMasterVerifier(JSON.stringify({ version: 'v1', salt: 'a'.repeat(31), hash: validHash })),
    ).toBeNull();
    expect(
      parseMasterVerifier(
        JSON.stringify({ version: 'v1', salt: 'a'.repeat(129), hash: validHash }),
      ),
    ).toBeNull();
    expect(
      parseMasterVerifier(JSON.stringify({ version: 'v1', salt: 'g'.repeat(32), hash: validHash })),
    ).toBeNull();
    expect(
      parseMasterVerifier(
        JSON.stringify({ version: 'v1', salt: validSalt32, hash: 'c'.repeat(63) }),
      ),
    ).toBeNull();
    expect(
      parseMasterVerifier(
        JSON.stringify({ version: 'v1', salt: validSalt32, hash: 'c'.repeat(65) }),
      ),
    ).toBeNull();
    expect(
      parseMasterVerifier(
        JSON.stringify({ version: 'v1', salt: validSalt32, hash: 'z'.repeat(64) }),
      ),
    ).toBeNull();
  });

  it('generates cryptographically random hex tokens of requested byte length', () => {
    const t1 = generateRandomHex(32);
    const t2 = generateRandomHex(32);
    expect(t1).toMatch(/^[0-9a-f]{64}$/);
    expect(t2).toMatch(/^[0-9a-f]{64}$/);
    expect(t1).not.toBe(t2);
  });
});
