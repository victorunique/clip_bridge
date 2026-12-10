import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT_PATH = resolve(process.cwd(), 'scripts/prepare-cf-config.mjs');
const EXAMPLE_PATH = resolve(process.cwd(), 'wrangler.example.jsonc');

const tempDirs: string[] = [];

function createTempWorkspace(sourceContent?: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'clipbridge-cf-config-'));
  tempDirs.push(dir);
  if (sourceContent !== undefined) {
    writeFileSync(join(dir, 'wrangler.example.jsonc'), sourceContent, 'utf8');
  } else {
    copyFileSync(EXAMPLE_PATH, join(dir, 'wrangler.example.jsonc'));
  }
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('scripts/prepare-cf-config.mjs', () => {
  it('parses the repository wrangler.example.jsonc with trailing commas and writes valid wrangler.jsonc', () => {
    const cwd = createTempWorkspace();
    const stdout = execFileSync(process.execPath, [SCRIPT_PATH], {
      cwd,
      env: {
        ...process.env,
        CF_D1_DATABASE_ID: '11111111-2222-3333-4444-555555555555',
        CF_D1_DATABASE_NAME: 'clipbridge-prod',
        CF_R2_BUCKET_NAME: 'clipbridge-files-prod',
        CF_CUSTOM_DOMAIN: 'clip.example.org',
        CF_APP_ORIGIN: 'https://clip.example.org',
      },
      encoding: 'utf8',
    });

    expect(stdout).toContain('Generated wrangler.jsonc for https://clip.example.org');

    const generated = JSON.parse(readFileSync(join(cwd, 'wrangler.jsonc'), 'utf8')) as {
      routes: Array<{ pattern: string; custom_domain: boolean }>;
      d1_databases: Array<{ database_name: string; database_id: string }>;
      r2_buckets: Array<{ bucket_name: string }>;
      vars: { APP_ORIGIN: string };
      assets: { run_worker_first: boolean };
    };

    expect(generated.routes).toEqual([{ pattern: 'clip.example.org', custom_domain: true }]);
    expect(generated.d1_databases[0]?.database_name).toBe('clipbridge-prod');
    expect(generated.d1_databases[0]?.database_id).toBe('11111111-2222-3333-4444-555555555555');
    expect(generated.r2_buckets[0]?.bucket_name).toBe('clipbridge-files-prod');
    expect(generated.vars.APP_ORIGIN).toBe('https://clip.example.org');
    expect(generated.assets.run_worker_first).toBe(true);
  });

  it('strips line and block comments while preserving URLs and commas inside string literals', () => {
    const jsonc = `{
      // Line comment
      "name": "clipbridge",
      /* Block comment */
      "routes": [{ "pattern": "clip.example.com", "custom_domain": true, },],
      "d1_databases": [{ "binding": "DB", "database_name": "clipbridge", "database_id": "id", },],
      "r2_buckets": [{ "binding": "FILES", "bucket_name": "clipbridge-files", },],
      "vars": {
        "APP_ORIGIN": "https://clip.example.com",
        "NOTE": "keep // slashes and ,} inside strings",
      },
    }`;
    const cwd = createTempWorkspace(jsonc);

    execFileSync(process.execPath, [SCRIPT_PATH], {
      cwd,
      env: {
        ...process.env,
        CF_D1_DATABASE_ID: 'db-123',
        CF_CUSTOM_DOMAIN: 'https://clip.test.dev/',
      },
      encoding: 'utf8',
    });

    const generated = JSON.parse(readFileSync(join(cwd, 'wrangler.jsonc'), 'utf8')) as {
      routes: Array<{ pattern: string; custom_domain: boolean }>;
      vars: { APP_ORIGIN: string; NOTE: string };
    };

    expect(generated.routes).toEqual([{ pattern: 'clip.test.dev', custom_domain: true }]);
    expect(generated.vars.APP_ORIGIN).toBe('https://clip.test.dev');
    expect(generated.vars.NOTE).toBe('keep // slashes and ,} inside strings');
  });
});
