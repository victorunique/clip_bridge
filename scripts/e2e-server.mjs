import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const PORT = Number(process.env.E2E_PORT ?? '8787');
const ORIGIN = `https://127.0.0.1:${PORT}`;
const PASSWORD = process.env.E2E_MASTER_PASSWORD ?? 'ClipBridge-E2E-Test-Password-192bit!';

const rootDir = process.cwd();
const tmpDir = resolve(rootDir, '.wrangler/e2e');
rmSync(tmpDir, { recursive: true, force: true });
mkdirSync(tmpDir, { recursive: true });

const salt = randomBytes(16).toString('hex');
const hash = createHash('sha256').update(`${salt}:${PASSWORD}`, 'utf8').digest('hex');
const verifier = JSON.stringify({ version: 'e2e-v1', salt, hash });

const wranglerConfigPath = resolve(tmpDir, 'wrangler.jsonc');
const persistDir = resolve(tmpDir, 'state');

const wranglerConfig = {
  name: 'clipbridge-e2e',
  main: resolve(rootDir, 'worker/src/index.ts'),
  compatibility_date: '2026-12-09',
  assets: {
    directory: resolve(rootDir, 'web/dist'),
    binding: 'ASSETS',
    not_found_handling: 'single-page-application',
    run_worker_first: true,
  },
  d1_databases: [
    {
      binding: 'DB',
      database_name: 'clipbridge-e2e',
      database_id: '00000000-0000-0000-0000-000000000000',
      migrations_dir: resolve(rootDir, 'migrations'),
    },
  ],
  r2_buckets: [
    {
      binding: 'FILES',
      bucket_name: 'clipbridge-e2e-files',
    },
  ],
  vars: {
    APP_ORIGIN: ORIGIN,
    MASTER_VERIFIER: verifier,
    AUTH_GLOBAL_MAX_ATTEMPTS: '500',
  },
};

writeFileSync(wranglerConfigPath, JSON.stringify(wranglerConfig, null, 2));

const wranglerBin = resolve(rootDir, 'node_modules/.bin/wrangler');
const env = {
  ...process.env,
  WRANGLER_LOG_PATH: resolve(tmpDir, 'logs'),
};

execFileSync(
  wranglerBin,
  [
    'd1',
    'migrations',
    'apply',
    'DB',
    '--local',
    '--config',
    wranglerConfigPath,
    '--persist-to',
    persistDir,
  ],
  { stdio: 'inherit', env },
);

const child = spawn(
  wranglerBin,
  [
    'dev',
    '--local',
    '--local-protocol',
    'https',
    '--ip',
    '127.0.0.1',
    '--port',
    String(PORT),
    '--config',
    wranglerConfigPath,
    '--persist-to',
    persistDir,
  ],
  { stdio: 'inherit', env },
);

const shutdown = () => {
  child.kill('SIGTERM');
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
child.on('exit', (code) => process.exit(code ?? 0));
