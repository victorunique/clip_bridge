import { LIMITS } from '@clipbridge/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../worker/src/app.js';
import type { Env } from '../../worker/src/env.js';
import { createMasterVerifier } from '../../worker/src/services/crypto.js';
import { createTestD1 } from './helpers/sqliteD1.js';

const ORIGIN = 'https://clip.test';
const MASTER_PASSWORD = 'Test-High-Entropy-Password-192bit!';

describe('Worker Phase 1 integration (Auth + Text Inbox + Quota)', () => {
  let now = 1_765_000_000;
  let env: Env;
  let rawSql: ReturnType<typeof createTestD1>['raw'];
  let app: ReturnType<typeof createApp>;

  beforeEach(async () => {
    now = 1_765_000_000;
    const { db, raw } = createTestD1();
    rawSql = raw;
    env = {
      DB: db,
      MASTER_VERIFIER: await createMasterVerifier(MASTER_PASSWORD, 'v1'),
      APP_ORIGIN: ORIGIN,
    };
    app = createApp(() => now);
  });

  function req(
    path: string,
    init: RequestInit & { cookie?: string; origin?: string | null } = {},
  ): Promise<Response> {
    const headers = new Headers(init.headers);
    const method = init.method ?? 'GET';
    if (init.origin !== null && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      headers.set('Origin', init.origin ?? ORIGIN);
    }
    if (init.cookie) {
      headers.set('Cookie', init.cookie);
    }
    return Promise.resolve(app.fetch(new Request(`${ORIGIN}${path}`, { ...init, headers }), env));
  }

  async function unlock(
    password = MASTER_PASSWORD,
    remember = false,
  ): Promise<{
    res: Response;
    cookie: string;
  }> {
    const res = await req('/api/auth/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password, remember }),
    });
    const setCookie = res.headers.get('Set-Cookie') ?? '';
    const cookie = setCookie.split(';')[0] ?? '';
    return { res, cookie };
  }

  it('F01: rejects unauthenticated access to all private endpoints and unknown API routes', async () => {
    const endpoints: Array<[string, string]> = [
      ['GET', '/api/auth/session'],
      ['POST', '/api/auth/logout'],
      ['POST', '/api/auth/revoke-all'],
      ['GET', '/api/items'],
      ['POST', '/api/items/text'],
      ['GET', '/api/items/550e8400-e29b-41d4-a716-446655440000'],
      ['POST', '/api/items/550e8400-e29b-41d4-a716-446655440000/code'],
      ['GET', '/api/items/by-code/000001'],
      ['DELETE', '/api/items/550e8400-e29b-41d4-a716-446655440000'],
      ['GET', '/api/quota'],
    ];

    for (const [method, path] of endpoints) {
      const res = await req(path, { method });
      expect(res.status, `${method} ${path}`).toBe(401);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
    }

    const unknown = await req('/api/does-not-exist');
    expect(unknown.status).toBe(404);
    const body = (await unknown.json()) as { error: { code: string } };
    expect(body.error.code).toBe('NOT_FOUND');
  });

  it('F01: fails closed on missing security config and rejects cross-site or missing Origin', async () => {
    const badOrigin = await req('/api/auth/unlock', {
      method: 'POST',
      origin: 'https://evil.example',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: MASTER_PASSWORD, remember: false }),
    });
    expect(badOrigin.status).toBe(403);

    const noOrigin = await req('/api/auth/unlock', {
      method: 'POST',
      origin: null,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: MASTER_PASSWORD, remember: false }),
    });
    expect(noOrigin.status).toBe(403);

    env.MASTER_VERIFIER = undefined;
    const noVerifier = await req('/api/auth/session');
    expect(noVerifier.status).toBe(503);
  });

  it('F07: unlocks with secure cookie, handles remember/logout/revoke-all/expiry/rotation', async () => {
    const wrong = await unlock('wrong-password', false);
    expect(wrong.res.status).toBe(401);

    const s1 = await unlock(MASTER_PASSWORD, false);
    expect(s1.res.status).toBe(200);
    const setCookie1 = s1.res.headers.get('Set-Cookie') ?? '';
    expect(setCookie1).toContain(`${LIMITS.SESSION_COOKIE_NAME}=`);
    expect(setCookie1).toContain('HttpOnly');
    expect(setCookie1).toContain('Secure');
    expect(setCookie1).toContain('SameSite=Strict');
    expect(setCookie1).not.toContain('Max-Age=');

    const s2 = await unlock(MASTER_PASSWORD, true);
    expect(s2.res.status).toBe(200);
    expect(s2.res.headers.get('Set-Cookie')).toContain(
      `Max-Age=${LIMITS.REMEMBER_SESSION_TTL_SECONDS}`,
    );

    const check1 = await req('/api/auth/session', { cookie: s1.cookie });
    expect(check1.status).toBe(200);

    // Logout s1 does not invalidate s2
    const logout1 = await req('/api/auth/logout', { method: 'POST', cookie: s1.cookie });
    expect(logout1.status).toBe(204);
    expect((await req('/api/auth/session', { cookie: s1.cookie })).status).toBe(401);
    expect((await req('/api/auth/session', { cookie: s2.cookie })).status).toBe(200);

    // Revoke all invalidates s2 via auth_epoch increment
    const s3 = await unlock(MASTER_PASSWORD, false);
    const revoke = await req('/api/auth/revoke-all', { method: 'POST', cookie: s3.cookie });
    expect(revoke.status).toBe(204);
    expect((await req('/api/auth/session', { cookie: s2.cookie })).status).toBe(401);
    expect((await req('/api/auth/session', { cookie: s3.cookie })).status).toBe(401);

    // Expiry enforcement
    const s4 = await unlock(MASTER_PASSWORD, false);
    now += LIMITS.SESSION_TTL_SECONDS + 1;
    expect((await req('/api/auth/session', { cookie: s4.cookie })).status).toBe(401);

    // Verifier rotation invalidates existing session
    const s5 = await unlock(MASTER_PASSWORD, false);
    env.MASTER_VERIFIER = await createMasterVerifier('New-Rotated-Password-192bit!', 'v2');
    expect((await req('/api/auth/session', { cookie: s5.cookie })).status).toBe(401);
  });

  it('F07: enforces D1 global rate limit window and edge rate limiter', async () => {
    for (let i = 0; i < LIMITS.AUTH_GLOBAL_MAX_ATTEMPTS; i++) {
      const attempt = await unlock('bad-password', false);
      expect(attempt.res.status).toBe(401);
    }
    const blocked = await unlock(MASTER_PASSWORD, false);
    expect(blocked.res.status).toBe(429);
    expect(Number(blocked.res.headers.get('Retry-After'))).toBeGreaterThan(0);

    // Window resets after expiry
    now += LIMITS.AUTH_GLOBAL_WINDOW_SECONDS + 1;
    const recovered = await unlock(MASTER_PASSWORD, false);
    expect(recovered.res.status).toBe(200);

    // Edge limiter rejects immediately
    env.LOGIN_LIMITER = {
      async limit() {
        return { success: false };
      },
    };
    const edgeBlocked = await unlock(MASTER_PASSWORD, false);
    expect(edgeBlocked.res.status).toBe(429);
  });

  it('F02/F04/F05/F06: creates text verbatim, enforces idempotency, codes, pagination, expiry, and atomic quota', async () => {
    const { cookie } = await unlock(MASTER_PASSWORD, true);
    const sampleText =
      '你好 ClipBridge 🚀\r\nconst url = "https://example.com/?a=1&b=2";\n  indented';
    const key1 = '11111111-1111-4111-8111-111111111111';

    const createdRes = await req('/api/items/text', {
      method: 'POST',
      cookie,
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': key1,
      },
      body: JSON.stringify({ text: sampleText, ttlSeconds: 3600 }),
    });
    expect(createdRes.status).toBe(201);
    const created = (await createdRes.json()) as {
      data: { id: string; text: string; sizeBytes: number };
    };
    expect(created.data.text).toBe(sampleText);

    // Idempotent replay with same payload returns same item
    const replay = await req('/api/items/text', {
      method: 'POST',
      cookie,
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key1 },
      body: JSON.stringify({ text: sampleText, ttlSeconds: 3600 }),
    });
    expect(replay.status).toBe(201);
    expect(((await replay.json()) as { data: { id: string } }).data.id).toBe(created.data.id);

    // Idempotent replay with different payload returns 409 CONFLICT
    const conflict = await req('/api/items/text', {
      method: 'POST',
      cookie,
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key1 },
      body: JSON.stringify({ text: 'different text', ttlSeconds: 3600 }),
    });
    expect(conflict.status).toBe(409);

    // Quota reflects exact UTF-8 byte usage
    const quota1 = (await (await req('/api/quota', { cookie })).json()) as {
      data: { textUsed: number };
    };
    expect(quota1.data.textUsed).toBe(created.data.sizeBytes);

    // Generate 6-digit locator code (idempotent) and fetch by code
    const codeRes = await req(`/api/items/${created.data.id}/code`, { method: 'POST', cookie });
    expect(codeRes.status).toBe(200);
    const code = ((await codeRes.json()) as { data: { code: string } }).data.code;
    expect(code).toMatch(/^[0-9]{6}$/);

    const codeRes2 = await req(`/api/items/${created.data.id}/code`, { method: 'POST', cookie });
    expect(((await codeRes2.json()) as { data: { code: string } }).data.code).toBe(code);

    const byCode = await req(`/api/items/by-code/${code}`, { cookie });
    expect(byCode.status).toBe(200);
    expect(((await byCode.json()) as { data: { text: string } }).data.text).toBe(sampleText);

    // List pagination (limit=1 with second item)
    now += 10;
    const key2 = '22222222-2222-4222-8222-222222222222';
    await req('/api/items/text', {
      method: 'POST',
      cookie,
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key2 },
      body: JSON.stringify({ text: 'second item', ttlSeconds: 86_400 }),
    });

    const page1 = (await (await req('/api/items?limit=1', { cookie })).json()) as {
      data: { items: Array<{ id: string }>; nextCursor: string | null };
    };
    expect(page1.data.items).toHaveLength(1);
    expect(page1.data.nextCursor).not.toBeNull();

    const page2 = (await (
      await req(`/api/items?limit=1&cursor=${page1.data.nextCursor}`, { cookie })
    ).json()) as {
      data: { items: Array<{ id: string }>; nextCursor: string | null };
    };
    expect(page2.data.items).toHaveLength(1);
    expect(page2.data.items[0]?.id).toBe(created.data.id);

    // Delete first item releases quota and creates tombstone (replay returns 410)
    const del = await req(`/api/items/${created.data.id}`, { method: 'DELETE', cookie });
    expect(del.status).toBe(204);

    const replayAfterDelete = await req('/api/items/text', {
      method: 'POST',
      cookie,
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key1 },
      body: JSON.stringify({ text: sampleText, ttlSeconds: 3600 }),
    });
    expect(replayAfterDelete.status).toBe(410);

    // Expiry check on second item (advance clock past 24h)
    const item2Id = page1.data.items[0]!.id;
    now += 86_401;
    expect((await req(`/api/items/${item2Id}`, { cookie })).status).toBe(410);

    // Atomic quota cap enforcement via SQLite CHECK constraint
    rawSql.exec('UPDATE quota SET text_cap_bytes = text_used + 5 WHERE id = 1;');
    const overCap = await req('/api/items/text', {
      method: 'POST',
      cookie,
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': '33333333-3333-4333-8333-333333333333',
      },
      body: JSON.stringify({ text: '123456', ttlSeconds: 3600 }),
    });
    expect(overCap.status).toBe(413);
  });

  it('validates malformed requests, missing APP_ORIGIN, oversized payloads, and 404 branches', async () => {
    // Missing APP_ORIGIN fails closed with 503
    const savedOrigin = env.APP_ORIGIN;
    env.APP_ORIGIN = undefined;
    const noAppOrigin = await req('/api/auth/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: MASTER_PASSWORD, remember: false }),
    });
    expect(noAppOrigin.status).toBe(503);
    env.APP_ORIGIN = savedOrigin;

    // Non-JSON content type and malformed JSON
    const badCt = await req('/api/auth/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: 'hello',
    });
    expect(badCt.status).toBe(400);

    const badJson = await req('/api/auth/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{not-json',
    });
    expect(badJson.status).toBe(400);

    const oversizedUnlock = await req('/api/auth/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'a'.repeat(LIMITS.MAX_UNLOCK_BODY_BYTES), remember: false }),
    });
    expect(oversizedUnlock.status).toBe(400);

    const { cookie } = await unlock(MASTER_PASSWORD, false);

    // Invalid query params and filters
    expect((await req('/api/items?kind=invalid', { cookie })).status).toBe(400);
    expect((await req('/api/items?limit=999', { cookie })).status).toBe(400);
    expect((await req('/api/items?cursor=not-valid', { cookie })).status).toBe(400);
    expect((await req('/api/items?kind=text', { cookie })).status).toBe(200);
    expect((await req('/api/items?kind=file', { cookie })).status).toBe(200);
    expect((await req('/api/items?kind=image', { cookie })).status).toBe(200);

    // Invalid idempotency key, malformed JSON, oversized text
    expect(
      (
        await req('/api/items/text', {
          method: 'POST',
          cookie,
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'bad' },
          body: JSON.stringify({ text: 'hi' }),
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await req('/api/items/text', {
          method: 'POST',
          cookie,
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': '44444444-4444-4444-8444-444444444444',
          },
          body: '{bad',
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await req('/api/items/text', {
          method: 'POST',
          cookie,
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': '55555555-5555-4555-8555-555555555555',
          },
          body: JSON.stringify({ text: 'x'.repeat(LIMITS.MAX_TEXT_BYTES + 1), ttlSeconds: 3600 }),
        })
      ).status,
    ).toBe(413);

    // Invalid IDs / codes and 404s
    expect((await req('/api/items/not-uuid', { cookie })).status).toBe(400);
    expect((await req('/api/items/by-code/abc', { cookie })).status).toBe(400);
    expect((await req('/api/items/by-code/000099', { cookie })).status).toBe(404);
    expect((await req('/api/items/99999999-9999-4999-8999-999999999999', { cookie })).status).toBe(
      404,
    );
    expect(
      (
        await req('/api/items/99999999-9999-4999-8999-999999999999/code', {
          method: 'POST',
          cookie,
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await req('/api/items/99999999-9999-4999-8999-999999999999', {
          method: 'DELETE',
          cookie,
        })
      ).status,
    ).toBe(404);
  });
});
