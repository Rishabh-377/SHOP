# SHOP tasks

Last updated 2026-12-08. Status describes work in the supplied workspace.

## Completed

- [x] Read-only onboarding audit of source, configuration, data schema, tests, and historical reports.
- [x] Verified 33 of 33 Vitest tests across seven files, lint, TypeScript, both Prisma schema validations, and an isolated configured production build. The build warned about the `jose` Edge import chain and Sentry configuration deprecation.
- [x] Verified SQLite integrity and foreign keys read-only. Earlier isolated QA covered customer signup/login, cart persistence, public route checks, and signed webhook creation and sequential replay.
- [x] Created the seven root-level handoff documents recorded in [CHANGELOG.md](CHANGELOG.md).

## In progress

No implementation task was active at the close of the documentation phase.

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
| Establish history and compare uncommitted work | The provided SHOP directory has no Git metadata. Obtain the original checkout, repository, or approved starting snapshot. |
| Verify a complete Stripe purchase and provider retries | Access to matching Stripe test-mode credentials and a reachable test webhook. The synthetic local webhook result covers the application's handler only. |
| Prove production data and recovery | A disposable PostgreSQL deployment and an approved restore target. Migration SQL and shell scripts alone do not establish runtime readiness. |
| Verify alerts and production configuration | A connected Sentry project and access to staging or deployment evidence. |
