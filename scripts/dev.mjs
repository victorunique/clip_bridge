import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const rootDir = process.cwd();
const localConfig = resolve(rootDir, 'wrangler.local.jsonc');
const configPath = existsSync(localConfig)
  ? localConfig
  : resolve(rootDir, 'wrangler.example.jsonc');
const wranglerBin = resolve(rootDir, 'node_modules/.bin/wrangler');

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
    '8787',
    '--config',
    configPath,
  ],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      WRANGLER_LOG_PATH: resolve(rootDir, '.wrangler/logs'),
    },
  },
);

child.on('exit', (code) => process.exit(code ?? 0));
