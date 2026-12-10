import { isValidUuid } from '@clipbridge/shared';

export interface CursorData {
  readonly createdAt: number;
  readonly id: string;
}

export function encodeCursor(createdAt: number, id: string): string {
  const raw = `${createdAt}:${id}`;
  return btoa(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64Url(input: string): string | null {
  if (input.length === 0 || !/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  try {
    return atob(padded + '='.repeat(padLen));
  } catch {
    return null;
  }
}

export function decodeCursor(cursor: string): CursorData | null {
  const raw = decodeBase64Url(cursor);
  if (!raw) return null;
  const colonIdx = raw.indexOf(':');
  if (colonIdx <= 0) return null;
  const tsPart = raw.slice(0, colonIdx);
  const idPart = raw.slice(colonIdx + 1);
  if (!/^[0-9]+$/.test(tsPart)) return null;
  const createdAt = Number(tsPart);
  if (!Number.isSafeInteger(createdAt) || createdAt < 0) return null;
  if (!isValidUuid(idPart)) return null;
  return { createdAt, id: idPart };
}
