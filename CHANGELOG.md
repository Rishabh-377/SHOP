# Changelog

This log starts with the Codex documentation handoff. Earlier project reports contain historical claims and context.

## 2026-12-08

- Added [agent guidance](AGENTS.md), [product context](docs/engineering/PROJECT_CONTEXT.md), [architecture](docs/engineering/ARCHITECTURE.md), [roadmap](docs/product/ROADMAP.md), [task status](docs/engineering/TASKS.md), and [bug register](docs/engineering/BUGS.md). Added this changelog as the baseline for future verified changes.
- Recorded the audit's local verification results, release blockers, and remaining deployment checks. This release entry covers documentation only.

### Phase 3 repository foundation

- Initialized local `main` from the supplied workspace and committed the reviewed snapshot at `c946d0241105f9057070ec9941d57d7e4c8f0368`. Created `fix/p0-security-hardening` for the next phase.
- Added [.gitignore](.gitignore) and reviewed 112 candidate files for secret or generated content before making the baseline commit.
- Verified tests, lint, TypeScript, both Prisma schemas, and a configured production build on Node 20 and Node 24. Recorded commands, warnings, and open verification in [TASKS.md](docs/engineering/TASKS.md#phase-3-verification). No application behavior or dependency versions changed.

### Phase 4 framework and administrator security

- Patched Next.js, React, React DOM, Sentry, Zod, and affected PostCSS packages. Moved bcrypt and Zod into the runtime dependency set.
- Replaced shared admin authentication with exact identity and role validation, versioned administrator sessions, database-backed protected routes and actions, safe redirects, and an operator-only administrator provisioner.
- Added admin action and session regression tests plus production-mode browser coverage of administrator, customer, and native form journeys. Recorded results, dependency advisories, and remaining release work in [TASKS.md](docs/engineering/TASKS.md#phase-4-framework-and-authentication).

### Phase 5A authentication and order privacy

- Scoped account and tracking reads to database ownership or a signed browser credential for a single guest order. Removed personal fields from tracking and bound new signed-in purchases to the server-verified customer identity.
- Added database-backed customer session validation and logout revocation using existing fields. Added guarded administrator fulfillment transitions and security regressions for customer, guest, checkout, and administrator paths.
- Preserved the Phase 4 checkpoint. No database schema changes or automatic legacy ownership assignments.

### Phase 5B checkout financial integrity

- Centralized USD price and coupon calculations. Added checkout review, durable price snapshots, and idempotent PaymentIntent association.
- Added signed payment verification, reconciliation for payment and stock exceptions, and private checkout status. Removed redirect-driven cart clearing.
- Added additive migrations, pricing and webhook regressions, a concurrent SQLite coupon test, and a browser checkout check. Production deployment remains on hold.

### Phase 5C inventory reservations

- Allocate available stock and coupon capacity in one checkout transaction. Capture or release stock after verified payment outcomes.
- Add expired reservation cleanup with a durable lease, administrator recovery and stock controls, and an optional authenticated job endpoint.
- Add additive migrations and isolated SQLite, PostgreSQL, and browser regression coverage.

### Phase 5D dependency security

- Pin Node 24 LTS for development and CI, remediate npm advisories, remove unused direct dependencies, and require explicit Prisma client generation after a lifecycle-disabled install.
- Verify npm registry provenance and SHA-512 package integrity. Run full and production npm advisory gates in Actions alongside lint, type checks, schema validation, build, Chrome, and disposable PostgreSQL. Add conservative Dependabot version-update configuration.
- Verify 93 automated, six browser, and 23 real PostgreSQL tests locally. Both npm audit scopes reported zero findings. See the [advisory and verification ledger](docs/engineering/TASKS.md#phase-5d-dependency-security). Production release remains on hold.

### Phase 5E payment staging

- Add isolated loopback PostgreSQL staging with a private sandbox configuration, synthetic data, offline cleanup smoke tests, local diagnostics, and a read-only Stripe payment verification command.
- Add structured payment and cleanup signals and withhold private checkout requests and Stripe return references from Sentry. Cover signed synthetic retry, deduplication, and log privacy on the existing database suites.
- Add the [reproducible staging and staff runbook](docs/guides/STAGING_PAYMENTS.md). Real Stripe and alert delivery evidence remains blocked pending test credentials and an approved destination.

### 2026-12-09 staging startup fix

- Set a deterministic locale on disposable PostgreSQL child processes and surface the startup log when PostgreSQL fails. Verified Homebrew PostgreSQL 17.12 startup and bind-failure diagnostics on Apple Silicon.

### Phase 5E.1 commercial demo

- Add isolated local demo startup, generated synthetic identities, catalog and order fixtures, and truthful payment-unavailable behavior.
- Repair legacy development SQLite checkout schema and add a startup check and verified backup upgrade command.
- Refresh storefront and merchant dashboard, fix search and unsupported marketing claims, and add protected coupon, category and saved-address workflows.

### Phase 5F customer accounts

- Add mailbox verification, password recovery and change, confirmed email change, security notifications and database-validated session revocation.
- Share purpose-scoped database rate limits across instances. Use private synthetic local mail capture and trusted HTTPS links for hosted delivery.
- Add customer profile and address editing, default shipping selection, persistent account wishlist and one-time scoped guest recovery.
- Apply additive SQLite and PostgreSQL identity migrations and verify the upgraded development and commercial demo data against protected backups.

### Phase 6 commerce operations

- Add a durable refund ledger, dual staff approval for sandbox execution, Stripe refund reconciliation, and currency-separated captured sales and refund reporting.
- Add private return requests, merchant inspection, and idempotent stock restoration independent of refunds.
- Add guarded fulfillment history, carrier tracking, and independent review of payment and refund exceptions.
- Add authenticated operational maintenance and heartbeat, strengthen database upgrade checks, and serve the isolated commercial demo in production mode.

### Phase 7 merchant management · 2026-12-09

- Added a merchant permission matrix, owner-controlled staff administration, forced temporary-password replacement, and versioned staff session revocation.
- Added currency-separated captured sales and refunds, period filters, permission-scoped CSV exports and export auditing.
- Added confirmed CSV imports, catalog filters and bulk status, guarded low-stock thresholds and durable inventory movements.
- Added a protected customer directory and actual purchase segments without linking old guest orders by email.
- Added public branding and policy settings, reporting offsets, redacted merchant activity, image host restrictions and extended synthetic orders. Fixed native browser registration and login while preserving server-side redirect validation.
- Applied additive local SQLite migrations after verified protected backups. See [Phase 7 verification](docs/engineering/TASKS.md#phase-7-verification) for results and release gates.

### Phase 7.1 dependency maintenance · 2026-12-09

- Moved Dependabot version updates to the default branch and added routine major-version exclusions for the Prisma CLI and client.
- Updated the Node LTS security pin and engine minimum to 24.24.0. Preserved the resolved npm dependencies.
- Documented the verified dependency inventory, Prisma 7 migration plan and repository safeguards. [Phase 7.1 verification](docs/engineering/TASKS.md#phase-71-dependency-maintenance)

### Phase 7.2 Prisma migration · 2026-12-10

- Migrated to Prisma 7.10.1 with SQLite and PostgreSQL adapters, explicit database configs and generated clients.
- Kept existing SQL migrations and added a regression for writes outside a rolling-back interactive transaction. Recorded preserved data, release limits and rollback steps. [Phase 7.2 verification](docs/engineering/TASKS.md#phase-72-controlled-prisma-7-migration)

### Phase 7.3 framework and lint migration · 2026-12-10

- Upgraded to Next.js 16.5.1 and ESLint 10.16.0. Migrated security headers to Proxy, enabled clean route type generation, standardized Turbopack, and added a PostgreSQL production build to CI.
- Preserved Prisma 7 schemas and adapters. Added browser coverage for security headers, independent customer sessions, filters, wishlist, recovery and refund commitments. Verified browser and server telemetry privacy using a local Sentry mock.
- Restored equivalent ESLint coverage for the applicable pre-migration rules, added a lint acceptance check in CI, and repaired relocated documentation references.

### Phase 8A privileged authentication · 2026-12-11

- Added mandatory staff TOTP, separately authorized activation, recovery codes, and revocable sessions.
- Applied fresh verification to staff security changes, refund approval, sensitive reconciliation, and merchant settings. Added additive SQLite and PostgreSQL schema migrations and fixture coverage.

## Phase 8B — Indian commerce

- Added explicit USD and INR handling, non-destructive migrations, and fresh-authenticated INR catalog cutover.
- Added Indian saved addresses, PIN-based delivery, effective-dated GST quotes, and IST and currency-aware reporting.
- Added an isolated synthetic INR demo with dispatch documents, credit note infrastructure and order ownership checks.
- Corrected category authorization to require the category permission at both boundaries.

### Phase 8B CTO financial integrity corrections

- Reject stale product and coupon writes across currency cutover. Enforce shared amount limits and guard archived USD reactivation.
- Separate verified captures, settled and committed refunds, and unmatched evidence across reporting while preserving historical records.
- Keep bounded database-only retries and exercise stale edits in Chrome and both database adapters.

## Phase 8C Razorpay sandbox checkpoint

- Added INR Standard Checkout with signed confirmation, durable webhook intake and stock and coupon reconciliation.
- Added sandbox refund execution, payment operations and scoped financial reports.
- Added a disposable launcher and deterministic browser fixtures.

## Phase 8C CTO recovery corrections

- Persisted sandbox identity, staff MFA and pending payment recovery across restarts.
- Added durable polling backoff and operator escalation, authenticated failed-refund recovery, and audited financial exception resolution.
- Added deterministic browser restart and separate refund approval journeys.

## Phase 8D storefront and branding

- Added an editorial storefront with a responsive collection track, shared commerce layout and a persistent reduced-motion control.
- Added a protected merchant studio, private previews, compatible image uploads, portable profiles and audited fresh-MFA revision publishing and restore.
- Preserved payment and order authority and extended both isolated database workflows with additive branding migrations. See the [verification ledger](docs/engineering/TASKS.md#phase-8d-white-label-storefront).


## Phase 8D independent review corrections

Storefront Studio now preserves its acknowledged draft version across validation errors. Private previews share storefront presentation with visitor mutations disabled. Static marquees keep long copy readable, merchant and visitor motion controls apply consistently, and product share metadata uses the published brand. Operators can reclaim a single unused private image with fresh MFA and an audit record.


## Phase 8D cursor and scroll refinement

Added optional fine-pointer interactions, lazy approved gallery crossfades, layered hero velocity and parallax, scoped image and typography reveals, and short storefront route transitions. Earlier profiles inherit their existing decorative motion choice for the pointer setting.

## Phase 8D global motion and visual QA

Kept product details in normal document flow and measured the horizontal showcase against available space. Added shared overlay scroll locking and focus restoration, accessible image enlargement, restrained route feedback and original synthetic catalog illustrations. Added production-mode browser regression coverage and recorded desktop and mobile visual evidence.

## Phase 8D final acceptance

Kept the horizontal showcase mounted across blocking overlays, corrected empty and mixed-verification review summaries, and replaced unverified demo artwork with reproducible original illustrations. Added focused browser and rendering regressions and refreshed synthetic visual evidence.

## Unreleased — Phase 8D.1

- Added an opt-in public demo profile, isolated simulated checkout and temporary branding, guarded PostgreSQL provisioning and a read-only merchant showcase.
- Prepared Render configuration, security documentation and local production verification. No cloud deployment was performed.

## Unreleased — Phase 8D.2

- Added an immutable bundled catalog and synthetic commerce configuration for the database-free public demo. Preserved storefront browsing, INR simulation, visitor-specific order tracking and branding, and the read-only merchant showcase.
- Kept the PostgreSQL reader audit in a separate disposable verification profile. Added production browser verification with database credentials rejected and server network access blocked outside the build worker's loopback IPC channel.

## 2026-12-18 — Public demo deployment and presentation

- Deployed the reviewed database-free Phase 8D.2 release to [Render Free](https://shop-ecommerce-jis3.onrender.com) with explicit owner authorization and automatic deploys disabled. Verified hosted liveness, readiness, catalog, cart, simulated checkout, order tracking and read-only merchant showcase. Extended hosted acceptance remains open in Issue #39.
- Added the live demo URL and actual desktop, mobile, checkout and merchant screenshots from the reviewed production build to the repository README. Recorded Phase 8E merchant onboarding planning in Issue #42. No app code, migrations, dependency versions, or production payment authorization changed.
