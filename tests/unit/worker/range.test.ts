import { describe, expect, it } from 'vitest';
import { buildContentDisposition, parseSingleRange } from '../../../worker/src/services/range.js';

describe('range parser and content-disposition sanitiser', () => {
  it('returns none when Range header is absent', () => {
    expect(parseSingleRange(null, 100)).toEqual({ kind: 'none' });
    expect(parseSingleRange(undefined, 100)).toEqual({ kind: 'none' });
    expect(parseSingleRange('', 100)).toEqual({ kind: 'none' });
  });

  it('parses start-end, open-ended, and suffix byte ranges accurately', () => {
    expect(parseSingleRange('bytes=0-9', 100)).toEqual({
      kind: 'single',
      start: 0,
      end: 9,
      length: 10,
    });
    expect(parseSingleRange('bytes=50-', 100)).toEqual({
      kind: 'single',
      start: 50,
      end: 99,
      length: 50,
    });
    expect(parseSingleRange('bytes=90-999', 100)).toEqual({
      kind: 'single',
      start: 90,
      end: 99,
      length: 10,
    });
    expect(parseSingleRange('bytes=-20', 100)).toEqual({
      kind: 'single',
      start: 80,
      end: 99,
      length: 20,
    });
    expect(parseSingleRange('bytes=-500', 100)).toEqual({
      kind: 'single',
      start: 0,
      end: 99,
      length: 100,
    });
  });

  it('rejects multi-range, malformed, zero-size, and unsatisfiable ranges', () => {
    expect(parseSingleRange('bytes=0-1, 2-3', 100)).toEqual({ kind: 'unsatisfiable' });
    expect(parseSingleRange('items=0-1', 100)).toEqual({ kind: 'unsatisfiable' });
    expect(parseSingleRange('bytes=-', 100)).toEqual({ kind: 'unsatisfiable' });
    expect(parseSingleRange('bytes=-0', 100)).toEqual({ kind: 'unsatisfiable' });
    expect(parseSingleRange('bytes=100-110', 100)).toEqual({ kind: 'unsatisfiable' });
    expect(parseSingleRange('bytes=10-5', 100)).toEqual({ kind: 'unsatisfiable' });
    expect(parseSingleRange('bytes=0-0', 0)).toEqual({ kind: 'unsatisfiable' });
  });

  it('builds safe RFC 5987 Content-Disposition headers stripping CR/LF, controls, and slashes', () => {
    expect(buildContentDisposition('report.pdf')).toBe(
      'attachment; filename="report.pdf"; filename*=UTF-8\'\'report.pdf',
    );
    expect(buildContentDisposition('报告 (2026)!.pdf')).toBe(
      'attachment; filename="__ (2026)!.pdf"; filename*=UTF-8\'\'%E6%8A%A5%E5%91%8A%20%282026%29%21.pdf',
    );
    expect(buildContentDisposition('bad\r\n"../../evil\\file.txt')).toBe(
      'attachment; filename="bad_....evilfile.txt"; filename*=UTF-8\'\'bad%22....evilfile.txt',
    );
    expect(buildContentDisposition('\r\n/\\')).toBe(
      'attachment; filename="download"; filename*=UTF-8\'\'download',
    );
  });
});
