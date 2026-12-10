import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const d1DatabaseId = process.env.CF_D1_DATABASE_ID;
const customDomain = process.env.CF_CUSTOM_DOMAIN;
const appOrigin = process.env.CF_APP_ORIGIN ?? (customDomain ? `https://${customDomain}` : '');
const r2BucketName = process.env.CF_R2_BUCKET_NAME ?? 'clipbridge-files';
const d1DatabaseName = process.env.CF_D1_DATABASE_NAME ?? 'clipbridge';

if (!d1DatabaseId || !customDomain || !appOrigin) {
  process.stderr.write(
    'Missing required Cloudflare build variables: CF_D1_DATABASE_ID, CF_CUSTOM_DOMAIN (and optional CF_APP_ORIGIN).\n',
  );
  process.exit(1);
}

const examplePath = resolve(process.cwd(), 'wrangler.example.jsonc');
const targetPath = resolve(process.cwd(), 'wrangler.jsonc');

const raw = readFileSync(examplePath, 'utf8');
const config = JSON.parse(raw);

config.routes = [{ pattern: customDomain, custom_domain: true }];
config.d1_databases[0].database_name = d1DatabaseName;
config.d1_databases[0].database_id = d1DatabaseId;
config.r2_buckets[0].bucket_name = r2BucketName;
config.vars.APP_ORIGIN = appOrigin;

writeFileSync(targetPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
process.stdout.write(
  `Generated wrangler.jsonc for ${appOrigin} (D1: ${d1DatabaseName}, R2: ${r2BucketName}).\n`,
);
