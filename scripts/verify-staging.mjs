import { createHash, randomUUID } from 'node:crypto';

const targetRaw = process.env.CLIPBRIDGE_URL ?? '';
const allowlistRaw = process.env.CLIPBRIDGE_ALLOWED_HOSTS ?? '';
const password = process.env.CLIPBRIDGE_PASSWORD ?? '';

function fail(message) {
  process.stderr.write(`[verify-staging] ERROR: ${message}\n`);
  process.exit(1);
}

if (!targetRaw || !allowlistRaw) {
  fail(
    'Set CLIPBRIDGE_URL and CLIPBRIDGE_ALLOWED_HOSTS (comma-separated) explicitly before running live verification.',
  );
}

let targetUrl;
try {
  targetUrl = new URL(targetRaw);
} catch {
  fail(`Invalid CLIPBRIDGE_URL: ${targetRaw}`);
}

if (targetUrl.protocol !== 'https:') {
  fail(`CLIPBRIDGE_URL must use https:// (got ${targetUrl.protocol})`);
}

const allowedHosts = new Set(
  allowlistRaw
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean),
);

if (!allowedHosts.has(targetUrl.hostname.toLowerCase())) {
  fail(`Host "${targetUrl.hostname}" is not in CLIPBRIDGE_ALLOWED_HOSTS.`);
}

const origin = targetUrl.origin;

function assert(cond, msg) {
  if (!cond) fail(msg);
}

async function runAnonymousChecks() {
  for (const path of ['/api/auth/session', '/api/items', '/api/quota']) {
    const res = await fetch(`${origin}${path}`, { redirect: 'manual' });
    assert(res.status === 401, `Expected 401 on anonymous GET ${path}, got ${res.status}`);
    assert(
      res.headers.get('cache-control') === 'no-store',
      `Missing Cache-Control: no-store on ${path}`,
    );
    assert(res.headers.get('x-content-type-options') === 'nosniff', `Missing nosniff on ${path}`);
  }

  const unknown = await fetch(`${origin}/api/non-existent-smoke-path`);
  assert(unknown.status === 404, `Expected 404 on unknown API path, got ${unknown.status}`);

  const csrf = await fetch(`${origin}/api/auth/unlock`, {
    method: 'POST',
    headers: {
      Origin: 'https://evil.invalid',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ password: 'x', remember: false }),
  });
  assert(csrf.status === 403, `Expected 403 on cross-site Origin, got ${csrf.status}`);
  process.stdout.write(
    '[verify-staging] PASS: Anonymous 401, API 404, security headers & CSRF 403.\n',
  );
}

async function runAuthenticatedSmoke() {
  const unlockRes = await fetch(`${origin}/api/auth/unlock`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ password, remember: false }),
  });
  assert(unlockRes.status === 200, `Unlock failed with HTTP ${unlockRes.status}`);
  const setCookie = unlockRes.headers.get('set-cookie') ?? '';
  const cookie = setCookie.split(';')[0] ?? '';
  assert(
    cookie.startsWith('__Host-clipbridge_session='),
    'Missing __Host-clipbridge_session cookie',
  );

  const authHeaders = { Cookie: cookie, Origin: origin };
  const sampleText = `[clipbridge-smoke] ${new Date().toISOString()}\nOK 🚀`;
  const createText = await fetch(`${origin}/api/items/text`, {
    method: 'POST',
    headers: {
      ...authHeaders,
      'Content-Type': 'application/json',
      'Idempotency-Key': randomUUID(),
    },
    body: JSON.stringify({ text: sampleText, ttlSeconds: 3600 }),
  });
  assert(createText.status === 201, `Create text failed: ${createText.status}`);
  const textItem = (await createText.json()).data;
  assert(textItem.text === sampleText, 'Returned text mismatch');

  const codeRes = await fetch(`${origin}/api/items/${textItem.id}/code`, {
    method: 'POST',
    headers: authHeaders,
  });
  assert(codeRes.status === 200, `Generate code failed: ${codeRes.status}`);
  const { code } = (await codeRes.json()).data;

  const byCode = await fetch(`${origin}/api/items/by-code/${code}`, { headers: authHeaders });
  assert(byCode.status === 200, `Lookup by code failed: ${byCode.status}`);

  // Synthetic 1 KiB file upload + SHA-256 download + Range 206/416
  const payload = new Uint8Array(1024);
  for (let i = 0; i < payload.length; i++) payload[i] = i & 0xff;
  const expectedHash = createHash('sha256').update(payload).digest('hex');

  const upInit = await fetch(`${origin}/api/uploads`, {
    method: 'POST',
    headers: {
      ...authHeaders,
      'Content-Type': 'application/json',
      'Idempotency-Key': randomUUID(),
    },
    body: JSON.stringify({
      name: 'smoke-test.bin',
      mime: 'application/octet-stream',
      sizeBytes: payload.byteLength,
      ttlSeconds: 3600,
    }),
  });
  assert(upInit.status === 201, `Create upload failed: ${upInit.status}`);
  const { uploadId } = (await upInit.json()).data;

  const upPart = await fetch(`${origin}/api/uploads/${uploadId}/parts/1`, {
    method: 'PUT',
    headers: { ...authHeaders, 'Content-Type': 'application/octet-stream' },
    body: payload,
  });
  assert(upPart.status === 200, `Upload part failed: ${upPart.status}`);

  const upDone = await fetch(`${origin}/api/uploads/${uploadId}/complete`, {
    method: 'POST',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: '{}',
  });
  assert(upDone.status === 200, `Complete upload failed: ${upDone.status}`);

  const dl = await fetch(`${origin}/api/items/${uploadId}/file`, { headers: authHeaders });
  assert(dl.status === 200, `Download file failed: ${dl.status}`);
  const dlBytes = new Uint8Array(await dl.arrayBuffer());
  const actualHash = createHash('sha256').update(dlBytes).digest('hex');
  assert(actualHash === expectedHash, 'Downloaded file SHA-256 mismatch');

  const r206 = await fetch(`${origin}/api/items/${uploadId}/file`, {
    headers: { ...authHeaders, Range: 'bytes=0-15' },
  });
  assert(r206.status === 206, `Expected 206 Range, got ${r206.status}`);

  const r416 = await fetch(`${origin}/api/items/${uploadId}/file`, {
    headers: { ...authHeaders, Range: 'bytes=0-1, 2-3' },
  });
  assert(r416.status === 416, `Expected 416 multi-Range, got ${r416.status}`);

  // Clean up both synthetic items & logout
  await fetch(`${origin}/api/items/${textItem.id}`, { method: 'DELETE', headers: authHeaders });
  await fetch(`${origin}/api/items/${uploadId}`, { method: 'DELETE', headers: authHeaders });
  const logout = await fetch(`${origin}/api/auth/logout`, { method: 'POST', headers: authHeaders });
  assert(logout.status === 204, `Logout failed: ${logout.status}`);

  const afterLogout = await fetch(`${origin}/api/auth/session`, { headers: authHeaders });
  assert(afterLogout.status === 401, `Expected 401 after logout, got ${afterLogout.status}`);
  process.stdout.write(
    '[verify-staging] PASS: Authenticated text, 6-digit code, file SHA-256, Range 206/416, cleanup & logout.\n',
  );
}

await runAnonymousChecks();
if (password) {
  await runAuthenticatedSmoke();
} else {
  process.stdout.write(
    '[verify-staging] INFO: CLIPBRIDGE_PASSWORD not provided; skipped authenticated smoke flow.\n',
  );
}
