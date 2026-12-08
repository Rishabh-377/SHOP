# SHOP tasks

Last updated 2026-12-08. Status describes work in the supplied workspace.

## Completed

- [x] Read-only onboarding audit of source, configuration, data schema, tests, and historical reports.
- [x] Verified 33 of 33 Vitest tests across seven files, lint, TypeScript, both Prisma schema validations, and an isolated configured production build. The build warned about the `jose` Edge import chain and Sentry configuration deprecation.
- [x] Verified SQLite integrity and foreign keys read-only. Earlier isolated QA covered customer signup/login, cart persistence, public route checks, and signed webhook creation and sequential replay.
- [x] Created the seven root-level handoff documents recorded in [CHANGELOG.md](CHANGELOG.md).

- [x] Initialized local `main` and committed the reviewed workspace as `c946d0241105f9057070ec9941d57d7e4c8f0368`. Created and checked out `fix/p0-security-hardening`. There are no remotes.
- [x] Added repository exclusions and scanned the 112 candidate files before staging. Reran the requested checks on Node 20 and Node 24.

## In progress

No application implementation was active at the close of Phase 3.

## Pending

- [ ] P0 patch Next.js and secure admin session issuance. Diagnose the observed admin login failure in the same workstream.
- [ ] P0 enforce order ownership and verified guest access.
- [ ] P0 make quoted discounts, stock commitments, payments, and paid-order records consistent.
- [ ] P1 fix seed setup, payment confirmation, retry handling, and paid-order snapshots.
- [ ] P1 add integration coverage for admin, ownership, checkout, concurrent inventory, and PostgreSQL startup.
- [ ] P1 harden redirects, JSON-LD serialization, runtime validation, and rate limiting.
- [ ] P2 finish search, addresses, operational notifications, and UI accessibility. See the remaining [roadmap](ROADMAP.md).

## Blocked or awaiting evidence

| Task | Dependency |
| --- | --- |
| Recover or compare earlier history | The supplied folder had no Git metadata or parent repository. The Phase 3 root commit captures the supplied snapshot. An original checkout would be required for comparison. |
| Verify a complete Stripe purchase and provider retries | Access to matching Stripe test-mode credentials and a reachable test webhook. The synthetic local webhook result covers the application's handler only. |
| Prove production data and recovery | A disposable PostgreSQL deployment and an approved restore target. Migration SQL and shell scripts alone do not establish runtime readiness. |
| Verify alerts and production configuration | A connected Sentry project and access to staging or deployment evidence. |

## Phase 3 verification

Ran these commands with existing dependencies and a copied SQLite database in an isolated workspace. The default runtime was Node 24.15.0 with npm 11.12.1. The same commands passed with CI's Node major, using Node 20.20.2 and npm 10.8.2. Values in the build invocation below are synthetic fixtures.

| Command | Result |
| --- | --- |
| `npm test` | Exit 0, 33 tests in 7 suites. Vite warned about ESM syntax in a config loaded as CommonJS by its future native loader. |
| `npm run lint` | Exit 0, zero ESLint warnings or errors. |
| `npx --no-install tsc --noEmit --incremental false` | Exit 0. |
| `DATABASE_URL=file:./dev.db npx --no-install prisma validate --schema prisma/schema.prisma` | Exit 0, SQLite schema valid. |
| `DATABASE_URL=postgresql://localhost:5432/shop_fixture npx --no-install prisma validate --schema prisma/schema.postgresql.prisma` | Exit 0, PostgreSQL schema valid. Schema validation did not connect to PostgreSQL. |
| Configured `npm run build` below | Exit 0 on both runtimes, with all 17 static pages generated. The initial build reported `jose` Edge compatibility warnings for CompressionStream and DecompressionStream. Both reported Sentry client configuration deprecation. |
| `git fsck --full` | Exit 0 after root commit and branch creation. |

```sh
DATABASE_URL=file:"$PWD/prisma/dev.db" \
AUTH_SECRET=phase3_fixture_auth_secret_only \
ADMIN_SECRET=phase3_fixture_admin \
STRIPE_SECRET_KEY=sk_test_phase3_fixture \
STRIPE_WEBHOOK_SECRET=whsec_phase3_fixture \
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_phase3_fixture \
NEXT_PUBLIC_APP_URL=http://localhost:3000 \
NEXT_TELEMETRY_DISABLED=1 npm run build
```

Both Prisma checks warned that `package.json#prisma` is deprecated. The initial `git diff --cached --check` reported existing whitespace in the imported snapshot. Those files were preserved.

The [root ignore rules](.gitignore) exclude environment overrides, runtime SQLite and journal files, dumps, dependency and build output, logs, coverage, temp files, macOS metadata, and credential files. The template, schemas, migrations, tests, and documentation are tracked. The scan used local patterns for common provider tokens, private-key headers, credentialed URLs, and hardcoded secrets, plus exact comparisons against credential-like values in the excluded local environment. Findings were reviewed by location. No unresolved suspected real credential was found in the reviewed files. Stripe placeholder matches and fixed demo credentials were retained. Seeding fixed demo accounts into a deployed database would create a known-credential risk.

Phase 4 starts with the framework update and admin role enforcement. Historical Git provenance, staging PostgreSQL and restore, real Stripe test-mode checkout, and monitoring delivery remain unverified.
