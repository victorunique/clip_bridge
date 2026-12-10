import { createHash, randomBytes } from 'node:crypto';

const version = process.argv[2] || `v${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;
const password = randomBytes(24).toString('base64url');
const salt = randomBytes(16).toString('hex');
const hash = createHash('sha256').update(`${salt}:${password}`, 'utf8').digest('hex');
const verifier = JSON.stringify({ version, salt, hash });

process.stdout.write(
  '\n=== ClipBridge Master Password (shown once, store in a password manager) ===\n',
);
process.stdout.write(`${password}\n\n`);
process.stdout.write('=== MASTER_VERIFIER Secret value (set in Cloudflare Worker Secret) ===\n');
process.stdout.write(`${verifier}\n\n`);
process.stdout.write('Tip: Pipe directly without shell history:\n');
process.stdout.write('  npx wrangler secret put MASTER_VERIFIER\n');
