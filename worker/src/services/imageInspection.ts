import { LIMITS } from '@clipbridge/shared';

export type SafeImageMime = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';

export interface SafeImageInfo {
  readonly mime: SafeImageMime;
  readonly width: number;
  readonly height: number;
}

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const SOF_MARKERS = new Set([0xc0, 0xc1, 0xc2]);
const MAX_JPEG_SEGMENTS = 128;

function readU16BE(b: Uint8Array, o: number): number {
  return ((b[o] ?? 0) << 8) | (b[o + 1] ?? 0);
}

function readU16LE(b: Uint8Array, o: number): number {
  return (b[o] ?? 0) | ((b[o + 1] ?? 0) << 8);
}

function readU24LE(b: Uint8Array, o: number): number {
  return (b[o] ?? 0) | ((b[o + 1] ?? 0) << 8) | ((b[o + 2] ?? 0) << 16);
}

function readU32BE(b: Uint8Array, o: number): number {
  return (
    (((b[o] ?? 0) << 24) >>> 0) +
    (((b[o + 1] ?? 0) << 16) | ((b[o + 2] ?? 0) << 8) | (b[o + 3] ?? 0))
  );
}

function matchAscii(b: Uint8Array, offset: number, text: string): boolean {
  if (offset + text.length > b.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (b[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function parsePng(b: Uint8Array): SafeImageInfo | null {
  if (b.length < 24) return null;
  for (let i = 0; i < PNG_SIG.length; i++) {
    if (b[i] !== PNG_SIG[i]) return null;
  }
  if (!matchAscii(b, 12, 'IHDR')) return null;
  return { mime: 'image/png', width: readU32BE(b, 16), height: readU32BE(b, 20) };
}

function parseGif(b: Uint8Array): SafeImageInfo | null {
  if (b.length < 10) return null;
  if (!matchAscii(b, 0, 'GIF87a') && !matchAscii(b, 0, 'GIF89a')) return null;
  return { mime: 'image/gif', width: readU16LE(b, 6), height: readU16LE(b, 8) };
}

function parseVp8(b: Uint8Array): { width: number; height: number } | null {
  if (!matchAscii(b, 12, 'VP8 ') || b.length < 30) return null;
  if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
  return { width: readU16LE(b, 26) & 0x3fff, height: readU16LE(b, 28) & 0x3fff };
}

function parseVp8l(b: Uint8Array): { width: number; height: number } | null {
  if (!matchAscii(b, 12, 'VP8L') || b.length < 25 || b[20] !== 0x2f) return null;
  const bits =
    (b[21] ?? 0) | ((b[22] ?? 0) << 8) | ((b[23] ?? 0) << 16) | (((b[24] ?? 0) << 24) >>> 0);
  return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
}

function parseVp8x(b: Uint8Array): { width: number; height: number } | null {
  if (!matchAscii(b, 12, 'VP8X') || b.length < 30) return null;
  return { width: readU24LE(b, 24) + 1, height: readU24LE(b, 27) + 1 };
}

function parseWebp(b: Uint8Array): SafeImageInfo | null {
  if (b.length < 16 || !matchAscii(b, 0, 'RIFF') || !matchAscii(b, 8, 'WEBP')) return null;
  const dims = parseVp8(b) ?? parseVp8l(b) ?? parseVp8x(b);
  return dims ? { mime: 'image/webp', ...dims } : null;
}

function advanceJpegMarker(b: Uint8Array, pos: number): { marker: number; next: number } | null {
  let i = pos;
  if (i >= b.length || b[i] !== 0xff) return null;
  while (i < b.length && b[i] === 0xff) i++;
  if (i >= b.length) return null;
  return { marker: b[i] ?? 0, next: i + 1 };
}

function isStandaloneJpegMarker(marker: number): boolean {
  return marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8);
}

function readSofInfo(b: Uint8Array, next: number, len: number): SafeImageInfo | null {
  if (len < 7) return null;
  return { mime: 'image/jpeg', height: readU16BE(b, next + 3), width: readU16BE(b, next + 5) };
}

function readSegmentLength(b: Uint8Array, next: number): number | null {
  if (next + 2 > b.length) return null;
  const len = readU16BE(b, next);
  return len >= 2 && next + len <= b.length ? len : null;
}

function stepJpegSegment(
  b: Uint8Array,
  pos: number,
): { kind: 'found'; info: SafeImageInfo } | { kind: 'next'; pos: number } | { kind: 'stop' } {
  const step = advanceJpegMarker(b, pos);
  if (!step || step.marker === 0xd9 || step.marker === 0xda) return { kind: 'stop' };
  if (isStandaloneJpegMarker(step.marker)) return { kind: 'next', pos: step.next };
  const len = readSegmentLength(b, step.next);
  if (len === null) return { kind: 'stop' };
  if (SOF_MARKERS.has(step.marker)) {
    const info = readSofInfo(b, step.next, len);
    return info ? { kind: 'found', info } : { kind: 'stop' };
  }
  return { kind: 'next', pos: step.next + len };
}

function parseJpeg(b: Uint8Array): SafeImageInfo | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let pos = 2;
  for (let seg = 0; seg < MAX_JPEG_SEGMENTS && pos + 2 <= b.length; seg++) {
    const res = stepJpegSegment(b, pos);
    if (res.kind === 'found') return res.info;
    if (res.kind === 'stop') return null;
    pos = res.pos;
  }
  return null;
}

function detectFormat(headerBytes: Uint8Array): SafeImageInfo | null {
  return (
    parsePng(headerBytes) ??
    parseGif(headerBytes) ??
    parseWebp(headerBytes) ??
    parseJpeg(headerBytes)
  );
}

export function inspectSafeBitmap(
  headerBytes: Uint8Array,
  totalBytes: number,
): SafeImageInfo | null {
  if (totalBytes <= 0 || totalBytes > LIMITS.MAX_PREVIEW_BYTES) return null;
  const detected = detectFormat(headerBytes);
  if (!detected) return null;
  const validDims =
    detected.width > 0 &&
    detected.height > 0 &&
    detected.width * detected.height <= LIMITS.MAX_PREVIEW_PIXELS;
  return validDims ? detected : null;
}
