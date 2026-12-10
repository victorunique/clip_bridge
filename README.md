# ClipBridge

[简体中文](README.zh-CN.md) | **English (UK)**

ClipBridge is an open-source, self-hosted, single-owner asynchronous cross-device clipboard and file exchange tool built on **Cloudflare Workers Static Assets**, **D1**, and **R2 Standard**.

Upload text, code, URLs, images, or files up to **500 MiB** from one device, close the browser, and retrieve them later from any other device over HTTPS - with no client installation, no public sharing, and no traditional server to maintain.

## Features (v1.0.0 GA)

- **Single-Owner Master Password Auth (F01 / F07)**: 192-bit high-entropy random master password generated locally, stored as a versioned salted SHA-256 verifier in Cloudflare Worker Secrets. Sessions use `__Host-clipbridge_session` (`Secure; HttpOnly; SameSite=Strict; Path=/`) with 12-hour standard or 30-day "Remember this device" lifetimes, edge + D1 global rate limiting, strict `Origin` CSRF guards, logout, and one-click revoke-all.
- **Verbatim Text Exchange (F02)**: Paste text, code, URLs, Unicode, Emoji, and CRLF line endings up to **256 KiB UTF-8** without alteration; clipboard copy with manual fallback.
- **500 MiB Chunked Multi-File Exchange (F03 / F04 / F09)**: Select, drag-and-drop, or paste images (up to 20 files per batch, 2 concurrent uploads, sequential **8 MiB** chunks, 63 parts at 500 MiB). Automatic retry with exponential backoff + `Retry-After`, cancellation, same-page recovery, streaming same-origin downloads, RFC 5987 safe filenames, and HTTP `Range` (`206`/`416`).
- **Private Inbox & Optional 6-Digit Pickup Codes (F04)**: Cursor-paginated inbox with type filters (`All` / `Text` / `Images` / `Files`), optional 6-digit locator codes (preserving leading zeros; never an auth token), and private links (`/?item=<uuid>`).
- **Lifecycle & Atomic Budgets (F05 / F06)**: Default **24-hour** retention (`1h` / `24h` / `7d`), ordinary reading never deletes items, explicit confirmation for deletion, immediate expiry refusal (`410`), hourly bounded Cron cleanup, and SQLite trigger-enforced atomic storage caps (5 GB R2 / 100 MiB D1 text + monthly Class A/B attempt budgets).
- **Safe Bitmap Preview (F08)**: Bounded 64 KiB header inspection verifying real magic bytes and dimensions (`<= 10 MiB`, `<= 25M` pixels) for JPEG, PNG, GIF, and WebP only. SVG, HTML, and scripts are strictly attachment-only and never executed inline.
- **Bilingual, Accessible & Responsive (F10 / UX01-UX14)**: Full `en-GB` / `zh-CN` UI, Light / Dark / System themes, 320px-1920px responsive layout, keyboard focus traps, and automated WCAG 2.2 AA verification with zero third-party runtime requests.

## Non-Goals & Security Boundaries

- **Not End-to-End Encrypted (E2EE)**: Content is protected by HTTPS and private Cloudflare storage; Cloudflare account administrators can access stored data.
- **No Public Sharing / Real-Time Sync**: No anonymous links, no user accounts, no WebRTC/WebSocket, no media streaming, and no cross-reload upload resume.
- **Cloudflare Billing Notice**: Workers Free, D1 Free, and R2 Standard free allowances are **shared across your Cloudflare account**. Application budgets are protective estimates, not Cloudflare billing hard caps.

## Architecture Overview

```text
Browser A / B (React 19 + Vite + Tailwind v4 + i18next)
        |  Same-origin HTTPS + __Host-clipbridge_session Cookie
        v
Cloudflare Worker (Hono: routes -> services -> repositories -> bindings)
   ├── Static Assets (web/dist, strict CSP via _headers)
   ├── D1 SQLite (sessions, items, uploads, atomic quota triggers)
   ├── R2 Standard (private bucket, raw bytes & multipart)
   └── Hourly Cron (bounded batch cleanup)
```

## Local Development & Verification

Requires **Node.js 22 LTS** (`.nvmrc`).

```bash
npm ci
node scripts/init-secret.mjs          # Generate 192-bit master password & MASTER_VERIFIER
npm run typecheck                     # Strict TypeScript check across all workspaces
npm run lint                          # ESLint (--max-warnings 0, complexity <= 9)
npm run format:check                  # Prettier check
npm test                              # Vitest unit, fuzz & real SQLite D1 integration tests
npm run test:mutation                 # StrykerJS mutation testing (>= 85% threshold)
npm run build                         # Production web bundle + dry-run worker bundle
npm run test:e2e                      # Playwright 8-project cross-engine/device matrix
```

## Cloud Deployment (Cloudflare + GitHub Auto-Deploy)

Follow [docs/CLOUDFLARE-DEPLOY.md](docs/CLOUDFLARE-DEPLOY.md) for one-time Cloudflare Dashboard setup so every `git push origin main` automatically builds, applies D1 migrations, and deploys updates to your custom domain.

After deploying, run the non-destructive live smoke test against your domain:

```bash
CLIPBRIDGE_URL=https://clip.yourdomain.com \
CLIPBRIDGE_ALLOWED_HOSTS=clip.yourdomain.com \
npm run test:e2e:staging
```

## Operations, Secret Rotation & Recovery

See [docs/OPERATIONS.md](docs/OPERATIONS.md) for monitoring, budget alerts, master password rotation, emergency session revocation, D1/R2 reconciliation, rollback, and safe uninstall procedures.

## License

[MIT](LICENSE)
