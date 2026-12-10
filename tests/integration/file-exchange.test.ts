import { createHash } from 'node:crypto';
import { LIMITS } from '@clipbridge/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../worker/src/app.js';
import type { Env } from '../../worker/src/env.js';
import { runCleanupBatch } from '../../worker/src/jobs/cleanup.js';
import { createMasterVerifier } from '../../worker/src/services/crypto.js';
import { createMockR2, type MockR2Controller } from './helpers/mockR2.js';
import { createTestD1 } from './helpers/sqliteD1.js';

const ORIGIN = 'https://clip.test';
const MASTER_PASSWORD = 'Phase2-File-Exchange-Password-192bit!';

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

describe('Worker Phase 2 integration (Files, Multipart, Range, Quota, Cron)', () => {
  let now = 1_765_000_000;
  let env: Env;
  let rawSql: ReturnType<typeof createTestD1>['raw'];
  let r2: MockR2Controller;
  let app: ReturnType<typeof createApp>;
  let cookie = '';

  beforeEach(async () => {
    now = 1_765_000_000;
    const { db, raw } = createTestD1();
    rawSql = raw;
    r2 = createMockR2();
    env = {
      DB: db,
      FILES: r2.bucket,
      MASTER_VERIFIER: await createMasterVerifier(MASTER_PASSWORD, 'v1'),
      APP_ORIGIN: ORIGIN,
    };
    app = createApp(() => now);
    const res = await app.fetch(
      new Request(`${ORIGIN}/api/auth/unlock`, {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: MASTER_PASSWORD, remember: true }),
      }),
      env,
    );
    cookie = (res.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
  });

  function req(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    const method = init.method ?? 'GET';
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      headers.set('Origin', ORIGIN);
    }
    headers.set('Cookie', cookie);
    return Promise.resolve(app.fetch(new Request(`${ORIGIN}${path}`, { ...init, headers }), env));
  }

  it('F03/F04: uploads 0-byte and single-part binary files, downloads with Range 206/416 and safe headers', async () => {
    // 0-byte file
    const emptyInit = await req('/api/uploads', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': '10000000-0000-4000-8000-000000000001',
      },
      body: JSON.stringify({
        name: 'empty.txt',
        mime: 'text/plain',
        sizeBytes: 0,
        ttlSeconds: 3600,
      }),
    });
    expect(emptyInit.status).toBe(201);
    const emptyData = (await emptyInit.json()) as {
      data: { uploadId: string; mode: string; totalParts: number };
    };
    expect(emptyData.data.mode).toBe('single');
    expect(emptyData.data.totalParts).toBe(1);

    const emptyPut = await req(`/api/uploads/${emptyData.data.uploadId}/parts/1`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': '0' },
      body: new Uint8Array(0),
    });
    expect(emptyPut.status).toBe(200);

    const emptyComplete = await req(`/api/uploads/${emptyData.data.uploadId}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(emptyComplete.status).toBe(200);

    // Small binary file with Unicode filename
    const payload = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 250, 255]);
    const initRes = await req('/api/uploads', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': '10000000-0000-4000-8000-000000000002',
      },
      body: JSON.stringify({
        name: '测试文件.bin',
        mime: 'application/octet-stream',
        sizeBytes: payload.byteLength,
        ttlSeconds: 86_400,
      }),
    });
    expect(initRes.status).toBe(201);
    const { uploadId } = ((await initRes.json()) as { data: { uploadId: string } }).data;

    // Part upload + idempotent replay
    const put1 = await req(`/api/uploads/${uploadId}/parts/1`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: payload,
    });
    expect(put1.status).toBe(200);
    const put1Replay = await req(`/api/uploads/${uploadId}/parts/1`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: payload,
    });
    expect(put1Replay.status).toBe(200);

    const complete = await req(`/api/uploads/${uploadId}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(complete.status).toBe(200);

    // Full download SHA-256 verification
    const fullDl = await req(`/api/items/${uploadId}/file`);
    expect(fullDl.status).toBe(200);
    expect(fullDl.headers.get('Content-Type')).toBe('application/octet-stream');
    expect(fullDl.headers.get('Content-Disposition')).toContain("filename*=UTF-8''");
    expect(fullDl.headers.get('Accept-Ranges')).toBe('bytes');
    const downloaded = new Uint8Array(await fullDl.arrayBuffer());
    expect(sha256(downloaded)).toBe(sha256(payload));

    // Single Range 206
    const rangeRes = await req(`/api/items/${uploadId}/file`, {
      headers: { Range: 'bytes=2-5' },
    });
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers.get('Content-Range')).toBe(`bytes 2-5/${payload.byteLength}`);
    expect(new Uint8Array(await rangeRes.arrayBuffer())).toEqual(payload.subarray(2, 6));

    // Unsatisfiable / multi-range 416
    const badRange = await req(`/api/items/${uploadId}/file`, {
      headers: { Range: 'bytes=0-1, 2-3' },
    });
    expect(badRange.status).toBe(416);
    expect(badRange.headers.get('Content-Range')).toBe(`bytes */${payload.byteLength}`);
  });

  it('F03/F09: uploads 8 MiB + 1 B multipart file, supports status recovery and idempotent complete', async () => {
    const size = LIMITS.PART_SIZE_BYTES + 1;
    const part1 = new Uint8Array(LIMITS.PART_SIZE_BYTES);
    part1.fill(0xab);
    const part2 = new Uint8Array([0xcd]);
    const full = new Uint8Array(size);
    full.set(part1, 0);
    full.set(part2, LIMITS.PART_SIZE_BYTES);

    const initRes = await req('/api/uploads', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': '20000000-0000-4000-8000-000000000001',
      },
      body: JSON.stringify({ name: 'big.bin', mime: null, sizeBytes: size, ttlSeconds: 3600 }),
    });
    expect(initRes.status).toBe(201);
    const init = (await initRes.json()) as {
      data: { uploadId: string; mode: string; totalParts: number };
    };
    expect(init.data.mode).toBe('multipart');
    expect(init.data.totalParts).toBe(2);

    // Completing before parts uploaded returns 409
    const earlyComplete = await req(`/api/uploads/${init.data.uploadId}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(earlyComplete.status).toBe(409);

    // Upload part 1 and inspect recovery status
    const p1Res = await req(`/api/uploads/${init.data.uploadId}/parts/1`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: part1,
    });
    expect(p1Res.status).toBe(200);

    const statusRes = await req(`/api/uploads/${init.data.uploadId}`);
    expect(statusRes.status).toBe(200);
    expect(((await statusRes.json()) as { data: { doneParts: number[] } }).data.doneParts).toEqual([
      1,
    ]);

    // Upload part 2 with wrong length rejected, then valid part 2 succeeds
    const badP2 = await req(`/api/uploads/${init.data.uploadId}/parts/2`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array([1, 2]),
    });
    expect(badP2.status).toBe(400);

    const p2Res = await req(`/api/uploads/${init.data.uploadId}/parts/2`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: part2,
    });
    expect(p2Res.status).toBe(200);

    // Complete + idempotent repeat complete
    const comp1 = await req(`/api/uploads/${init.data.uploadId}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(comp1.status).toBe(200);
    const comp2 = await req(`/api/uploads/${init.data.uploadId}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(comp2.status).toBe(200);

    // Cancel after ready returns 409
    const cancelAfterReady = await req(`/api/uploads/${init.data.uploadId}`, { method: 'DELETE' });
    expect(cancelAfterReady.status).toBe(409);

    // Download SHA-256 matches original 8 MiB + 1 B
    const dl = await req(`/api/items/${init.data.uploadId}/file`);
    expect(dl.status).toBe(200);
    expect(sha256(new Uint8Array(await dl.arrayBuffer()))).toBe(sha256(full));
  });

  it('F05/F06/F09: enforces quota cap, cancel reservation release, R2 delete failure compensation, and Cron cleanup', async () => {
    // Reject > 500 MiB immediately
    const overMax = await req('/api/uploads', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': '30000000-0000-4000-8000-000000000001',
      },
      body: JSON.stringify({
        name: 'huge.bin',
        sizeBytes: LIMITS.MAX_FILE_BYTES + 1,
        ttlSeconds: 3600,
      }),
    });
    expect(overMax.status).toBe(413);

    // Shrink cap to 100 bytes to test atomic CHECK constraint
    rawSql.exec('UPDATE quota SET cap_bytes = 100 WHERE id = 1;');

    const ok1 = await req('/api/uploads', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': '30000000-0000-4000-8000-000000000002',
      },
      body: JSON.stringify({ name: 'a.bin', sizeBytes: 60, ttlSeconds: 3600 }),
    });
    expect(ok1.status).toBe(201);
    const id1 = ((await ok1.json()) as { data: { uploadId: string } }).data.uploadId;

    // Second 60-byte upload exceeds 100-byte cap -> 413
    const overCap = await req('/api/uploads', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': '30000000-0000-4000-8000-000000000003',
      },
      body: JSON.stringify({ name: 'b.bin', sizeBytes: 60, ttlSeconds: 3600 }),
    });
    expect(overCap.status).toBe(413);

    // Cancel first upload releases file_reserved back to 0
    const cancelRes = await req(`/api/uploads/${id1}`, { method: 'DELETE' });
    expect(cancelRes.status).toBe(204);
    const qAfterCancel = (await (await req('/api/quota')).json()) as {
      data: { fileReserved: number; fileUsed: number };
    };
    expect(qAfterCancel.data.fileReserved).toBe(0);

    // Upload a 40-byte file, complete it, then inject R2 delete failure -> 202 (quota still held)
    const u2 = await req('/api/uploads', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': '30000000-0000-4000-8000-000000000004',
      },
      body: JSON.stringify({ name: 'keep.bin', sizeBytes: 40, ttlSeconds: 3600 }),
    });
    const id2 = ((await u2.json()) as { data: { uploadId: string } }).data.uploadId;
    await req(`/api/uploads/${id2}/parts/1`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array(40),
    });
    await req(`/api/uploads/${id2}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });

    r2.failDelete = true;
    const del202 = await req(`/api/items/${id2}`, { method: 'DELETE' });
    expect(del202.status).toBe(202);
    expect((await req(`/api/items/${id2}/file`)).status).toBe(404);
    const qStillHeld = (await (await req('/api/quota')).json()) as { data: { fileUsed: number } };
    expect(qStillHeld.data.fileUsed).toBe(40);

    // R2 recovers -> Cron cleanup finishes deleting and releases fileUsed to 0
    r2.failDelete = false;
    const stats = await runCleanupBatch(env, now);
    expect(stats.filesCleaned).toBe(1);
    const qReleased = (await (await req('/api/quota')).json()) as { data: { fileUsed: number } };
    expect(qReleased.data.fileUsed).toBe(0);
  });

  it('handles upload validation errors, idempotency conflicts, deadlines, expired file downloads, and operation budgets', async () => {
    // Bad JSON, bad idempotency key, bad Content-Type on part, invalid IDs
    expect(
      (
        await req('/api/uploads', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'not-uuid' },
          body: '{}',
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await req('/api/uploads', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': '40000000-0000-4000-8000-000000000001',
          },
          body: '{bad-json',
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await req('/api/uploads/not-uuid/parts/1', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: new Uint8Array([1]),
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await req('/api/uploads/40000000-0000-4000-8000-000000000001/parts/1', {
          method: 'PUT',
          headers: { 'Content-Type': 'text/plain' },
          body: 'bad',
        })
      ).status,
    ).toBe(400);
    expect((await req('/api/uploads/not-uuid')).status).toBe(400);
    expect((await req('/api/uploads/40000000-0000-4000-8000-000000000099')).status).toBe(404);
    expect(
      (
        await req('/api/uploads/not-uuid/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        })
      ).status,
    ).toBe(400);
    expect((await req('/api/uploads/not-uuid', { method: 'DELETE' })).status).toBe(400);
    expect((await req('/api/items/not-uuid/file')).status).toBe(400);

    // Idempotent upload replay & parameter mismatch 409
    const key = '40000000-0000-4000-8000-000000000002';
    const first = await req('/api/uploads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify({ name: 'idem.bin', sizeBytes: 10, ttlSeconds: 3600 }),
    });
    expect(first.status).toBe(201);
    const { uploadId } = ((await first.json()) as { data: { uploadId: string } }).data;

    const replay = await req('/api/uploads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify({ name: 'idem.bin', sizeBytes: 10, ttlSeconds: 3600 }),
    });
    expect(replay.status).toBe(201);
    expect(((await replay.json()) as { data: { uploadId: string } }).data.uploadId).toBe(uploadId);

    const mismatch = await req('/api/uploads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify({ name: 'other.bin', sizeBytes: 10, ttlSeconds: 3600 }),
    });
    expect(mismatch.status).toBe(409);

    // Advance past upload deadline -> GET/PUT/complete return 410, Cron cleans stale upload
    now += LIMITS.UPLOAD_DEADLINE_SECONDS + 10;
    expect((await req(`/api/uploads/${uploadId}`)).status).toBe(410);
    expect(
      (
        await req(`/api/uploads/${uploadId}/parts/1`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: new Uint8Array(10),
        })
      ).status,
    ).toBe(410);
    expect(
      (
        await req(`/api/uploads/${uploadId}/complete`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        })
      ).status,
    ).toBe(410);

    const staleStats = await runCleanupBatch(env, now);
    expect(staleStats.uploadsCleaned).toBe(1);

    // Complete a file, then expire it -> download 410, Cron cleans expired ready file
    const uExp = await req('/api/uploads', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': '40000000-0000-4000-8000-000000000003',
      },
      body: JSON.stringify({ name: 'exp.bin', sizeBytes: 5, ttlSeconds: 3600 }),
    });
    const expId = ((await uExp.json()) as { data: { uploadId: string } }).data.uploadId;
    await req(`/api/uploads/${expId}/parts/1`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array([1, 2, 3, 4, 5]),
    });
    await req(`/api/uploads/${expId}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });

    // Exhaust Class B budget -> 429 on download
    rawSql.exec(
      "INSERT OR REPLACE INTO operation_budget (month_utc, class, attempted, limit_count) VALUES ('2025-12', 'B', 1000000, 1000000);",
    );
    expect((await req(`/api/items/${expId}/file`)).status).toBe(429);

    // Advance past 1h TTL -> 410 GONE, then Cron cleans expired file
    now += 3601;
    expect((await req(`/api/items/${expId}/file`)).status).toBe(410);
    const expStats = await runCleanupBatch(env, now);
    expect(expStats.filesCleaned).toBe(1);

    // Exhaust Class A budget -> 429 on new upload
    rawSql.exec(
      "INSERT OR REPLACE INTO operation_budget (month_utc, class, attempted, limit_count) VALUES ('2025-12', 'A', 100000, 100000);",
    );
    const budgetBlocked = await req('/api/uploads', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': '40000000-0000-4000-8000-000000000004',
      },
      body: JSON.stringify({ name: 'blocked.bin', sizeBytes: 5, ttlSeconds: 3600 }),
    });
    expect(budgetBlocked.status).toBe(429);

    // Tombstone replay on deleted file returns 410 GONE
    const tombReplay = await req('/api/uploads', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': '40000000-0000-4000-8000-000000000003',
      },
      body: JSON.stringify({ name: 'exp.bin', sizeBytes: 5, ttlSeconds: 3600 }),
    });
    expect(tombReplay.status).toBe(410);

    // Missing FILES binding fails closed with 503
    const savedFiles = env.FILES;
    env.FILES = undefined;
    expect(
      (
        await req('/api/uploads', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': '40000000-0000-4000-8000-000000000005',
          },
          body: JSON.stringify({ name: 'no-r2.bin', sizeBytes: 5, ttlSeconds: 3600 }),
        })
      ).status,
    ).toBe(503);
    expect((await req(`/api/items/${expId}/file`)).status).toBe(503);
    expect(
      (
        await req(`/api/uploads/${expId}/parts/1`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: new Uint8Array([1]),
        })
      ).status,
    ).toBe(503);
    expect(
      (
        await req(`/api/uploads/${expId}/complete`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        })
      ).status,
    ).toBe(503);
    env.FILES = savedFiles;
  });

  it('F08: previews valid PNG with safe headers and rejects spoofed SVG/HTML and >25M pixel images with 415', async () => {
    const uploadFile = async (name: string, mime: string, bytes: Uint8Array, key: string) => {
      const init = await req('/api/uploads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
        body: JSON.stringify({ name, mime, sizeBytes: bytes.byteLength, ttlSeconds: 3600 }),
      });
      const { uploadId } = ((await init.json()) as { data: { uploadId: string } }).data;
      await req(`/api/uploads/${uploadId}/parts/1`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: bytes,
      });
      await req(`/api/uploads/${uploadId}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      return uploadId;
    };

    // Valid PNG header (16x16)
    const validPng = new Uint8Array(24);
    validPng.set(
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52],
      0,
    );
    new DataView(validPng.buffer).setUint32(16, 16, false);
    new DataView(validPng.buffer).setUint32(20, 16, false);

    const pngId = await uploadFile(
      'safe.png',
      'image/png',
      validPng,
      '50000000-0000-4000-8000-000000000001',
    );
    const previewOk = await req(`/api/items/${pngId}/preview`);
    expect(previewOk.status).toBe(200);
    expect(previewOk.headers.get('Content-Type')).toBe('image/png');
    expect(previewOk.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(previewOk.headers.get('Cache-Control')).toBe('no-store');

    // Spoofed SVG claiming image/png -> 415
    const svgBytes = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    const svgId = await uploadFile(
      'evil.png',
      'image/png',
      svgBytes,
      '50000000-0000-4000-8000-000000000002',
    );
    expect((await req(`/api/items/${svgId}/preview`)).status).toBe(415);

    // Oversized dimensions (6000x5000 = 30M > 25M pixels) -> 415
    const hugeDimPng = new Uint8Array(validPng);
    new DataView(hugeDimPng.buffer).setUint32(16, 6000, false);
    new DataView(hugeDimPng.buffer).setUint32(20, 5000, false);
    const hugeId = await uploadFile(
      'huge-dim.png',
      'image/png',
      hugeDimPng,
      '50000000-0000-4000-8000-000000000003',
    );
    expect((await req(`/api/items/${hugeId}/preview`)).status).toBe(415);

    // Invalid UUID returns 400; missing item 404; missing FILES 503; Class B exhausted 429; expired 410
    expect((await req('/api/items/not-uuid/preview')).status).toBe(400);
    expect((await req('/api/items/50000000-0000-4000-8000-000000000099/preview')).status).toBe(404);
    const savedFiles = env.FILES;
    env.FILES = undefined;
    expect((await req(`/api/items/${pngId}/preview`)).status).toBe(503);
    env.FILES = savedFiles;

    rawSql.exec(
      "INSERT OR REPLACE INTO operation_budget (month_utc, class, attempted, limit_count) VALUES ('2025-12', 'B', 1000000, 1000000);",
    );
    expect((await req(`/api/items/${pngId}/preview`)).status).toBe(429);

    now += 3601;
    expect((await req(`/api/items/${pngId}/preview`)).status).toBe(410);
  });
});
