export type ParsedRange =
  | { kind: 'none' }
  | { kind: 'single'; start: number; end: number; length: number }
  | { kind: 'unsatisfiable' };

const RANGE_REGEX = /^bytes=([0-9]*)-([0-9]*)$/;

function parseSuffixRange(suffixRaw: string, totalSize: number): ParsedRange {
  const suffix = Number(suffixRaw);
  if (!Number.isSafeInteger(suffix) || suffix <= 0) return { kind: 'unsatisfiable' };
  const start = Math.max(0, totalSize - suffix);
  const end = totalSize - 1;
  return { kind: 'single', start, end, length: end - start + 1 };
}

function parseStartEndRange(startRaw: string, endRaw: string, totalSize: number): ParsedRange {
  const start = Number(startRaw);
  if (!Number.isSafeInteger(start) || start >= totalSize) return { kind: 'unsatisfiable' };
  if (endRaw === '') {
    const end = totalSize - 1;
    return { kind: 'single', start, end, length: end - start + 1 };
  }
  const parsedEnd = Number(endRaw);
  if (!Number.isSafeInteger(parsedEnd) || parsedEnd < start) return { kind: 'unsatisfiable' };
  const end = Math.min(parsedEnd, totalSize - 1);
  return { kind: 'single', start, end, length: end - start + 1 };
}

export function parseSingleRange(
  rangeHeader: string | null | undefined,
  totalSize: number,
): ParsedRange {
  if (!rangeHeader) return { kind: 'none' };
  if (totalSize <= 0) return { kind: 'unsatisfiable' };
  const match = RANGE_REGEX.exec(rangeHeader.trim());
  if (!match) return { kind: 'unsatisfiable' };
  const startRaw = match[1] ?? '';
  const endRaw = match[2] ?? '';
  if (startRaw === '' && endRaw === '') return { kind: 'unsatisfiable' };
  if (startRaw === '') return parseSuffixRange(endRaw, totalSize);
  return parseStartEndRange(startRaw, endRaw, totalSize);
}

function sanitiseFilename(raw: string): string {
  // Strip CR/LF, control chars, and path separators to prevent header injection and traversal.
  const cleaned = Array.from(raw)
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 0x20 && code !== 0x7f && ch !== '/' && ch !== '\\';
    })
    .join('')
    .trim();
  return cleaned.length > 0 ? cleaned : 'download';
}

function toAsciiFallback(name: string): string {
  const ascii = name
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\;]/g, '_')
    .trim();
  return ascii.length > 0 ? ascii : 'download';
}

function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export function buildContentDisposition(rawFilename: string): string {
  const safe = sanitiseFilename(rawFilename);
  const ascii = toAsciiFallback(safe);
  const encoded = encodeRfc5987(safe);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
