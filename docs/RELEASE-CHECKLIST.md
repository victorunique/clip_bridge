# ClipBridge v1.0.0 GA - Release Checklist

Baseline: PRD v3.0 / TDD v2.0 / UI-UX v1.0 / AGENTS.md v1.0  
Status: **v1.0.0 Release Candidate - All local & CI automated gates passed (56/56 Playwright 8-project matrix)**; awaiting owner cloud deployment & Go/No-Go sign-off

## Phase 1 - Engineering Foundation, Auth & Text

| Gate  | Requirement                                                                    | Status         | Evidence / Notes                                                            |
| ----- | ------------------------------------------------------------------------------ | -------------- | --------------------------------------------------------------------------- |
| P1-01 | Workspaces, CI, D1/R2 bindings, migrations, bilingual shell                    | Passed (Local) | `typecheck`, `lint`, `format:check`, `build`                                |
| P1-02 | F01 / UX01: Unauthenticated access denied (401/403), zero private leak         | Passed (Local) | `tests/integration/auth-and-text.test.ts` + `tests/e2e/phase1-core.spec.ts` |
| P1-03 | F02 / UX02: Text send (Unicode/Emoji/Code/URL/CRLF/256 KiB) & copy fallback    | Passed (Local) | Unit (`contracts.test.ts`), Integration, Playwright E2E                     |
| P1-04 | F07 / UX07: Master password verifier, 12h/30d sessions, rate limit, revoke-all | Passed (Local) | Unit (`crypto.test.ts`), Integration (SQLite D1), Playwright E2E            |
| P1-05 | F04/F05/F06 (text): Inbox, pagination, 6-digit code, TTL expiry, text quota    | Passed (Local) | Integration (SQLite triggers + CHECK constraints), Playwright E2E           |
| P1-06 | Playwright 3-engine critical path + dual isolated BrowserContext text exchange | Passed (Local) | Passed across all 8 Playwright projects (56/56)                             |
| P1-07 | Real Cloudflare Free CPU, Cookie, D1 transaction & cross-network text check    | Pending        | Owner cloud deployment via `docs/CLOUDFLARE-DEPLOY.md`                      |

## Phase 2 - Full File Exchange

| Gate  | Requirement                                                                       | Status         | Evidence / Notes                                                                                       |
| ----- | --------------------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------ |
| P2-01 | F03 / UX03: Multi-file queue, 8 MiB chunking, 0 B / 8 MiB / 500 MiB boundaries    | Passed (Local) | Unit (`contracts.test.ts`), Integration (`file-exchange.test.ts`), Playwright (`phase2-files.spec.ts`) |
| P2-02 | F04 / UX04: Streaming download, RFC 5987 filename, Range 206/416, SHA-256         | Passed (Local) | Unit (`range.test.ts`), Integration, Playwright 8-project SHA-256 verified                             |
| P2-03 | F05 / UX05: File TTL expiry, deleting state, Cron cleanup & orphan reconciliation | Passed (Local) | Integration (`cleanup.ts` 100% covered, R2 delete failure 202 -> Cron 204 recovery)                    |
| P2-04 | F06 / UX06: Concurrent quota reservation, operation budget, compensation          | Passed (Local) | Integration (SQLite CHECK rollback, cancel reservation release, Class A/B 429)                         |
| P2-05 | F09 / UX09: Weak network retries, cancel/complete race, session recovery          | Passed (Local) | Integration + Playwright injected 503 chunk retry verified across all 8 projects                       |
| P2-06 | Real Cloudflare R2 500 MiB SHA-256 & fault recovery                               | Pending        | Owner cloud deployment via `docs/CLOUDFLARE-DEPLOY.md`                                                 |

## Phase 3 - Experience, Preview & Quality Hardening

| Gate  | Requirement                                                                                  | Status         | Evidence / Notes                                                                                                  |
| ----- | -------------------------------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------- |
| P3-01 | F08 / UX08: Safe bitmap preview (JPEG/PNG/GIF/WebP), magic/pixel checks, SVG/HTML attachment | Passed (Local) | Unit + 200 fuzz tests (`imageInspection.test.ts`), Integration, Playwright PNG + spoofed SVG E2E                  |
| P3-02 | F10 / UX10: Complete zh-CN / en-GB UI, errors, ARIA, zero missing keys                       | Passed (Local) | `tests/unit/web/i18n.test.ts` (100% key parity) + Playwright E2E                                                  |
| P3-03 | UX11-UX13: Full responsive matrix (320-1920px), WCAG 2.2 AA, Light/Dark, bfcache privacy     | Passed (Local) | `@axe-core/playwright` 0 critical/serious violations (Light/Dark), 10 breakpoints 0 overflow, 0 external requests |
| P3-04 | Performance budget verified (initial JS gzip <= 200 KiB, CSS gzip <= 40 KiB)                 | Passed (Local) | Measured: Web JS **93.81 KiB gzip**, CSS **4.61 KiB gzip**, Worker **28.89 KiB gzip**                             |

## Phase 4 - GA Release & Operations Handoff

| Gate  | Requirement                                                                                     | Status         | Evidence / Notes                                                                                                |
| ----- | ----------------------------------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------- |
| P4-01 | UX15: Bilingual README, OPERATIONS.md, Cloudflare Git auto-deploy guide & smoke test script     | Passed         | `README.md`, `README.zh-CN.md`, `docs/CLOUDFLARE-DEPLOY.md`, `docs/OPERATIONS.md`, `scripts/verify-staging.mjs` |
| P4-02 | Full 8-project Playwright matrix + git secret hygiene audit                                     | Passed (Local) | **56/56 passed** across all 8 projects (1m 35s, 0 retries); zero secrets or `.dev.vars` tracked                 |
| P4-03 | Real cross-device acceptance (2 MacBooks + mobile across networks)                              | Pending        | Owner live verification after Cloudflare auto-deploy                                                            |
| P4-04 | Owner Go/No-Go approval, live smoke test (`npm run test:e2e:staging`) & `v1.0.0` GitHub Release | Pending        | Awaiting owner instruction for `git commit` / `git push`                                                        |
