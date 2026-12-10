import { LIMITS } from '@clipbridge/shared';
import { describe, expect, it } from 'vitest';
import { inspectSafeBitmap } from '../../../worker/src/services/imageInspection.js';

function makePngHeader(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(24);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.set([0x00, 0x00, 0x00, 0x0d], 8);
  buf.set([0x49, 0x48, 0x44, 0x52], 12); // IHDR
  const dv = new DataView(buf.buffer);
  dv.setUint32(16, width, false);
  dv.setUint32(20, height, false);
  return buf;
}

function makeGifHeader(version: '87a' | '89a', width: number, height: number): Uint8Array {
  const buf = new Uint8Array(10);
  const sig = `GIF${version}`;
  for (let i = 0; i < 6; i++) buf[i] = sig.charCodeAt(i);
  const dv = new DataView(buf.buffer);
  dv.setUint16(6, width, true);
  dv.setUint16(8, height, true);
  return buf;
}

function makeJpegHeader(width: number, height: number, marker = 0xc0): Uint8Array {
  // SOI (2) + APP0 (2 + 4) + SOF0/SOF2 (2 + 11) = 21 bytes
  const buf = new Uint8Array(21);
  buf.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00], 0);
  buf.set([0xff, marker, 0x00, 0x0b, 0x08], 8);
  const dv = new DataView(buf.buffer);
  dv.setUint16(13, height, false);
  dv.setUint16(15, width, false);
  return buf;
}

function makeWebpVp8x(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(30);
  const setAscii = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) buf[o + i] = s.charCodeAt(i);
  };
  setAscii(0, 'RIFF');
  setAscii(8, 'WEBP');
  setAscii(12, 'VP8X');
  const w = width - 1;
  const h = height - 1;
  buf[24] = w & 0xff;
  buf[25] = (w >> 8) & 0xff;
  buf[26] = (w >> 16) & 0xff;
  buf[27] = h & 0xff;
  buf[28] = (h >> 8) & 0xff;
  buf[29] = (h >> 16) & 0xff;
  return buf;
}

function makeWebpVp8(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(30);
  const setAscii = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) buf[o + i] = s.charCodeAt(i);
  };
  setAscii(0, 'RIFF');
  setAscii(8, 'WEBP');
  setAscii(12, 'VP8 ');
  buf.set([0x9d, 0x01, 0x2a], 23);
  const dv = new DataView(buf.buffer);
  dv.setUint16(26, width, true);
  dv.setUint16(28, height, true);
  return buf;
}

function makeWebpVp8l(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(25);
  const setAscii = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) buf[o + i] = s.charCodeAt(i);
  };
  setAscii(0, 'RIFF');
  setAscii(8, 'WEBP');
  setAscii(12, 'VP8L');
  buf[20] = 0x2f;
  const bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
  buf[21] = bits & 0xff;
  buf[22] = (bits >> 8) & 0xff;
  buf[23] = (bits >> 16) & 0xff;
  buf[24] = (bits >>> 24) & 0xff;
  return buf;
}

describe('safe bitmap image inspection (F08)', () => {
  it('detects valid PNG, GIF, WebP (VP8/VP8L/VP8X), and JPEG (SOF0/SOF2) headers', () => {
    expect(inspectSafeBitmap(makePngHeader(800, 600), 1024)).toEqual({
      mime: 'image/png',
      width: 800,
      height: 600,
    });
    expect(inspectSafeBitmap(makeGifHeader('89a', 320, 240), 512)).toEqual({
      mime: 'image/gif',
      width: 320,
      height: 240,
    });
    expect(inspectSafeBitmap(makeGifHeader('87a', 64, 64), 512)).toEqual({
      mime: 'image/gif',
      width: 64,
      height: 64,
    });
    expect(inspectSafeBitmap(makeWebpVp8(640, 480), 2048)).toEqual({
      mime: 'image/webp',
      width: 640,
      height: 480,
    });
    expect(inspectSafeBitmap(makeWebpVp8l(120, 90), 2048)).toEqual({
      mime: 'image/webp',
      width: 120,
      height: 90,
    });
    expect(inspectSafeBitmap(makeWebpVp8x(1920, 1080), 2048)).toEqual({
      mime: 'image/webp',
      width: 1920,
      height: 1080,
    });
    expect(inspectSafeBitmap(makeJpegHeader(1024, 768, 0xc0), 4096)).toEqual({
      mime: 'image/jpeg',
      width: 1024,
      height: 768,
    });
    expect(inspectSafeBitmap(makeJpegHeader(500, 400, 0xc2), 4096)).toEqual({
      mime: 'image/jpeg',
      width: 500,
      height: 400,
    });
  });

  it('rejects SVG, HTML, oversized bytes, >25M pixels, zero dimensions, and truncated/malformed headers', () => {
    const enc = new TextEncoder();
    expect(
      inspectSafeBitmap(enc.encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 100),
    ).toBeNull();
    expect(
      inspectSafeBitmap(enc.encode('<!doctype html><script>alert(1)</script>'), 100),
    ).toBeNull();
    expect(inspectSafeBitmap(makePngHeader(100, 100), 0)).toBeNull();
    expect(inspectSafeBitmap(makePngHeader(100, 100), LIMITS.MAX_PREVIEW_BYTES + 1)).toBeNull();
    expect(inspectSafeBitmap(makePngHeader(5000, 5001), 1000)).toBeNull();
    expect(inspectSafeBitmap(makePngHeader(5000, 5000), 1000)).not.toBeNull();
    expect(inspectSafeBitmap(makePngHeader(0, 100), 1000)).toBeNull();
    expect(inspectSafeBitmap(makePngHeader(100, 0), 1000)).toBeNull();
    expect(inspectSafeBitmap(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), 4)).toBeNull();
    expect(inspectSafeBitmap(new Uint8Array([0xff, 0xd8, 0xff, 0xda]), 4)).toBeNull();
    expect(inspectSafeBitmap(new Uint8Array([0xff, 0xd8, 0xff, 0xd0, 0xff, 0xd9]), 6)).toBeNull();
    expect(
      inspectSafeBitmap(new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x05, 0, 0, 0]), 9),
    ).toBeNull();
    expect(inspectSafeBitmap(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x01]), 6)).toBeNull();
    expect(inspectSafeBitmap(new Uint8Array([0xff, 0xd8, 0x00, 0x00]), 4)).toBeNull();
    expect(inspectSafeBitmap(new Uint8Array([0xff, 0xd8, 0xff, 0xff]), 4)).toBeNull();
    expect(inspectSafeBitmap(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), 4)).toBeNull();
    // Bad PNG IHDR chunk name
    const badPng = makePngHeader(10, 10);
    badPng[12] = 0x58;
    expect(inspectSafeBitmap(badPng, 24)).toBeNull();
    // Bad WebP VP8 sync bytes and unknown chunk
    const badVp8 = makeWebpVp8(10, 10);
    badVp8[23] = 0x00;
    expect(inspectSafeBitmap(badVp8, 30)).toBeNull();
    const badVp8b = makeWebpVp8(10, 10);
    badVp8b[24] = 0x00;
    expect(inspectSafeBitmap(badVp8b, 30)).toBeNull();
    const badVp8c = makeWebpVp8(10, 10);
    badVp8c[25] = 0x00;
    expect(inspectSafeBitmap(badVp8c, 30)).toBeNull();
    const badVp8l = makeWebpVp8l(10, 10);
    badVp8l[20] = 0x00;
    expect(inspectSafeBitmap(badVp8l, 25)).toBeNull();
    const badWebp = makeWebpVp8x(10, 10);
    badWebp[12] = 0x58;
    expect(inspectSafeBitmap(badWebp, 30)).toBeNull();
    const badRiff = makeWebpVp8x(10, 10);
    badRiff[0] = 0x00;
    expect(inspectSafeBitmap(badRiff, 30)).toBeNull();

    // Exact length-1 truncations & high-byte / SOF1 / fill-byte JPEG cases
    expect(inspectSafeBitmap(makePngHeader(10, 10).subarray(0, 23), 23)).toBeNull();
    expect(inspectSafeBitmap(makeGifHeader('89a', 10, 10).subarray(0, 9), 9)).toBeNull();
    expect(inspectSafeBitmap(makeWebpVp8(10, 10).subarray(0, 29), 29)).toBeNull();
    expect(inspectSafeBitmap(makeWebpVp8l(10, 10).subarray(0, 24), 24)).toBeNull();
    expect(inspectSafeBitmap(makeWebpVp8x(10, 10).subarray(0, 29), 29)).toBeNull();
    expect(inspectSafeBitmap(new Uint8Array([0xff, 0xd8, 0xff]), 3)).toBeNull();
    expect(inspectSafeBitmap(makePngHeader(1, 70000), 100)).toEqual({
      mime: 'image/png',
      width: 1,
      height: 70000,
    });
    expect(inspectSafeBitmap(makeWebpVp8x(70000, 1), 100)).toEqual({
      mime: 'image/webp',
      width: 70000,
      height: 1,
    });
    expect(inspectSafeBitmap(makeWebpVp8(16383, 1025), 100)).toEqual({
      mime: 'image/webp',
      width: 16383,
      height: 1025,
    });
    expect(inspectSafeBitmap(makeWebpVp8l(4096, 2048), 100)).toEqual({
      mime: 'image/webp',
      width: 4096,
      height: 2048,
    });
    expect(inspectSafeBitmap(makeJpegHeader(300, 200, 0xc1), 100)).toEqual({
      mime: 'image/jpeg',
      width: 300,
      height: 200,
    });
    // JPEG with fill 0xFF byte before SOF0 and standalone RST0 before SOF0
    const jpegWithFill = new Uint8Array([
      0xff, 0xd8, 0xff, 0xd0, 0xff, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x01, 0x02, 0x03, 0x04, 0, 0, 0,
      0,
    ]);
    expect(inspectSafeBitmap(jpegWithFill, 100)).toEqual({
      mime: 'image/jpeg',
      width: 0x0304,
      height: 0x0102,
    });
  });

  it('survives 200 deterministic fuzzed/corrupted payloads without throwing', () => {
    let seed = 0x12345678;
    const nextByte = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed & 0xff;
    };
    for (let i = 0; i < 200; i++) {
      const len = i % 64;
      const buf = new Uint8Array(len);
      for (let j = 0; j < len; j++) buf[j] = nextByte();
      if (i % 4 === 0 && len >= 2) {
        buf[0] = 0xff;
        buf[1] = 0xd8;
      }
      expect(() => inspectSafeBitmap(buf, Math.max(1, len))).not.toThrow();
    }
  });
});
