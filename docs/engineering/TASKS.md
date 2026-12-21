# SHOP tasks

Last updated 2026-12-08. Status describes work in the supplied workspace.

## Completed

- [x] Read-only onboarding audit of source, configuration, data schema, tests, and historical reports.
- [x] Verified 33 of 33 Vitest tests across seven files, lint, TypeScript, both Prisma schema validations, and an isolated configured production build. The build warned about the `jose` Edge import chain and Sentry configuration deprecation.
- [x] Verified SQLite integrity and foreign keys read-only. Earlier isolated QA covered customer signup/login, cart persistence, public route checks, and signed webhook creation and sequential replay.
- [x] Created the seven root-level handoff documents recorded in [CHANGELOG.md](../../CHANGELOG.md).

- [x] Initialized local `main` and committed the reviewed workspace as `c946d0241105f9057070ec9941d57d7e4c8f0368`. Created and checked out `fix/p0-security-hardening` during Phase 3. The private SHOP origin was connected in a later checkpoint.
- [x] Added repository exclusions and scanned the 112 candidate files before staging. Reran the requested checks on Node 20 and Node 24.

## In progress

No application implementation is active in Phase 5D. See the checkpoint and release gates below.

## Pending

- [x] P0 framework and admin hardening implemented in Phase 4. Verification and residual dependency findings are recorded below.
- [x] P0 enforce order ownership and scoped guest access in Phase 5A.
- [x] P0 implement authoritative quotes and inventory reservations in Phases 5B–5C. Real Stripe verification remains open.
- [ ] P1 fix seed setup and verify end-to-end payment confirmation and retries with Stripe test mode.
- [x] P1 cover admin, ownership, checkout, inventory concurrency, and PostgreSQL migration paths in regression suites.
- [ ] P1 harden redirects, JSON-LD serialization, runtime validation, and rate limiting.
- [ ] P2 finish search, addresses, operational notifications, and UI accessibility. See the remaining [roadmap](../product/ROADMAP.md).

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

The [root ignore rules](../../.gitignore) exclude environment overrides, runtime SQLite and journal files, dumps, dependency and build output, logs, coverage, temp files, macOS metadata, and credential files. The template, schemas, migrations, tests, and documentation are tracked. The scan used local patterns for common provider tokens, private-key headers, credentialed URLs, and hardcoded secrets, plus exact comparisons against credential-like values in the excluded local environment. Findings were reviewed by location. No unresolved suspected real credential was found in the reviewed files. Stripe placeholder matches and fixed demo credentials were retained. Seeding fixed demo accounts into a deployed database would create a known-credential risk.

Phase 4 starts with the framework update and admin role enforcement. Historical Git provenance, staging PostgreSQL and restore, real Stripe test-mode checkout, and monitoring delivery remain unverified.

## Phase 4 framework and authentication

- [x] Apply the Next.js 15 maintenance backport and matching React updates. Upgrade Sentry and Zod to their published fixes, and override Next.js's nested PostCSS to a patched 8.x release.
- [x] Replace the admin identity lookup and shared passphrase with exact email, bcrypt, and stored-role validation. Issue versioned admin sessions, guard protected reads and mutations against current database state, and add operator-only provisioning.
- [x] Diagnose the protected-route login failure seen during Phase 4. Next.js middleware normalized a 127.0.0.1 redirect to localhost, changing the origin. The earlier direct-login failure was intermittent and did not recur when replayed against the saved build. Protected pages now redirect on the server, and the login form renders the validated return path on the server.
- [ ] Resolve remaining production-scan findings and plan the next supported Next.js release before 15.x maintenance ends.
- [ ] Complete production financial and stock verification after the Phase 5A and 5B local fixes.

### Dependency evidence

| Package | Phase 3 lock | Phase 4 lock |
| --- | --- | --- |
| Next.js / ESLint Next config | 15.1.7 / 15.1.7 | 15.5.29 / 15.5.29 |
| React / React DOM | 19.0.0 / 19.0.0 | 19.2.9 / 19.2.9 |
| Sentry Next.js | 10.73.0 | 10.75.2 |
| Next.js nested PostCSS | 8.4.31 | 8.5.26 override |
| Root PostCSS | 8.5.26 | 8.5.34 |
| Zod | 4.4.3, dev | 4.6.6, runtime |
| bcryptjs | 3.0.3, dev | 3.0.3, runtime |
| Playwright | Absent | 1.62.1, dev |
| Prisma / jose / TypeScript | 6.19.3 / 6.2.10 / 5.9.3 | Same |

The original lock produced 15 package findings, including two critical, and 40 direct Next.js advisory matches. These were version-range matches, with app applicability depending on each advisory's conditions. They included React Flight RCE, middleware authorization bypass, RSC denial of service and source disclosure, image optimizer issues, and cache, rewrite, redirect, and Server Action issues. The final lock produced no direct Next.js or React findings and no critical findings. Consult the [Next.js security advisories](https://github.com/vercel/next.js/security/advisories), [15.5.29 release](https://github.com/vercel/next.js/releases/tag/v15.5.29), [Next.js maintenance policy](https://nextjs.org/support-policy), [React RSC bulletin](https://react.dev/blog/2025/12/03/critical-security-vulnerability-in-react-server-components), [React October 2026 advisory](https://github.com/advisories/GHSA-xqc2-xf4c-x3h3), [Sentry tunnel advisory](https://github.com/advisories/GHSA-mchm-gjx6-7h55), [Zod advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5), and [PostCSS advisory](https://github.com/advisories/GHSA-r28c-9q8g-f849).

`npm audit --omit=dev --json` ran successfully as a scan and exited 1 due to **4 high and 6 moderate package findings**. The high findings are Prisma CLI and config dependencies on deepmerge-ts and effect. The registry proposes a Prisma major migration. The moderate findings are Sentry bundler dependencies on glob and minimatch and their parent packages. These package chains are used for schema tooling or bundling. Their presence in the production install graph remains an open release item. The Sentry tunnel was unconfigured and the direct advisory is patched. See [deepmerge-ts](https://github.com/advisories/GHSA-ggr8-5vv4-36mx), [effect](https://github.com/advisories/GHSA-7589-6fvf-x4pw), [glob](https://github.com/advisories/GHSA-qxr8-q827-836c), and [minimatch](https://github.com/advisories/GHSA-g3hv-75wg-m249).

### Quality verification

- `npm ci --no-audit --no-fund` performed clean lockfile installs on Node 20.20.2 and 24.15.0.
- `npm test` passed **57 tests across eight suites**, including **25 new admin action, session, authorization, and redirect regression cases**. The real action, cookie handling, bcrypt, and JWT code run against mocked framework and Prisma boundaries. One older simulated fallback test was replaced with coverage of the actual action.
- `npm run lint`, `npx --no-install tsc --noEmit --incremental false`, and both `prisma validate --schema ...` commands from Phase 3 passed.
- Configured `npm run build` passed against fixture settings and generated 17 static pages. The browser runner also performs this production build.
- `npm run test:e2e` passed three Chrome journeys against a disposable SQLite database and a production-mode server. They cover staff login from a guarded URL, product archive surviving reload, dashboard and order access, secure cookie flags, logout and denial after logout, customer registration and login, customer-to-admin denial, account/logout, cart reload persistence, and native customer registration/logout without JavaScript.
- `git diff --check` and a changed-line scan for provider tokens, private keys, credentialed URLs, hardcoded secrets, and exact matches against excluded local environment values passed review. Matches were dummy hashes and locally scoped test fixtures.
- Remaining warnings include `next lint` and ESLint 8 deprecation, Vite config loading, Prisma config location, Sentry client config location, and Webpack cache serialization. Stripe, PostgreSQL deployment, disaster recovery, and real Sentry delivery remain unverified.

Readiness estimate **51/100**. The framework and administrator controls improved the audit's security dimension from 3/25 to 13/25 and QA from 9/15 to 11/15. Storefront, payments, and operations retain their earlier scores. Production remains on hold.

<details>
<summary>Original lockfile Next.js advisory IDs from npm audit</summary>

- **Critical** (5) `GHSA-9qr9-h5gf-34mp`, `GHSA-f82v-jwr5-mffw`, `GHSA-p293-qw3h-jr36`, `GHSA-2xp9-vwfh-vxw4`, `GHSA-2464-fhr4-w9xw`
- **High** (12) `GHSA-67rr-84xm-4c7r`, `GHSA-mwv6-3258-q52c`, `GHSA-h25m-26qc-wcjf`, `GHSA-q4gf-8mx6-v5v3`, `GHSA-8h8q-6873-q5fj`, `GHSA-mg66-mrh9-m8jx`, `GHSA-c4j6-fc7j-m34r`, `GHSA-36qx-fr4f-26g5`, `GHSA-m99w-x7hq-7vfj`, `GHSA-89xv-2m56-2m9x`, `GHSA-p9j2-gv94-2wf4`, `GHSA-p3m5-59mp-jv5r`
- **Moderate** (20) `GHSA-g5qg-72qw-gw5v`, `GHSA-xv57-4mr9-wg8v`, `GHSA-4342-x723-ch2f`, `GHSA-w37m-7fhw-fmv9`, `GHSA-9g9p-9gw9-jx7f`, `GHSA-ggv3-7p47-pfv8`, `GHSA-3x4c-7xq6-9pq8`, `GHSA-ffhc-5mcf-pf4q`, `GHSA-gx5p-jg67-6x7h`, `GHSA-h64f-5h5j-jqjh`, `GHSA-wfc6-r584-vfw7`, `GHSA-68g3-v927-f742`, `GHSA-4633-3j49-mh5q`, `GHSA-4c39-4ccg-62r3`, `GHSA-955p-x3mx-jcvp`, `GHSA-4jqv-mc3x-m676`, `GHSA-mcj8-r9mp-w47p`, `GHSA-7qx7-33qx-rqx2`, `GHSA-f3mh-rxg3-f5g2`, `GHSA-pc58-hwjq-p385`
- **Low** (3) `GHSA-3h52-269p-cp9r`, `GHSA-3g8h-86w9-wvmq`, `GHSA-vfv6-92ff-j949`

</details>

## Phase 5A order privacy and verification

- Enforced owner-only account and order reads, scoped guest cookie access, current customer identity checks, logout revocation, private responses, and minimized tracking data.
- Checkout ownership derives from the server session. Webhook fulfillment accepts ownership from Stripe's signed event metadata. Customer emails cannot claim orders.
- Local security tests exercise checkout binding, guest scope and expiry, authorized and unauthorized fulfillment transitions, account isolation, and copied-session revocation. Browser tests use a disposable database. Stripe gateway checkout remains unverified.
- Operational gaps include legacy guest recovery, distributed rate limiting, registration mailbox verification, and staged PostgreSQL/payment verification. Pricing, inventory, and the final payment state remain Phase 5B gates.

Verification passed in an isolated workspace with Node v20.20.2 using `npm test` (67 tests across 10 suites), `npm run lint`, `npx --no-install tsc --noEmit --incremental false`, and `npm run test:e2e` (production build and four Chrome journeys). The native logout regression required an origin-only referrer policy to keep Next.js server-action origin checks working.

## Phase 5B checkout checks

- `npm test` passed 82 tests across 11 suites, including the actual quote and checkout routes, signed synthetic webhook processing, durable exceptions, and SQLite concurrency. Stripe PaymentIntent creation remained mocked.
- ESLint, TypeScript, and SQLite and PostgreSQL schema validation passed. The additive migration was applied to a disposable Phase 5A SQLite schema containing a synthetic order. Integrity validation returned `ok`, the order remained, and both new tables were queryable.
- Real Stripe test mode is blocked by placeholder-only credentials. PostgreSQL transaction verification is blocked by unavailable local PostgreSQL tooling and a stopped Docker daemon. Schema validation requires no PostgreSQL server.
- Phase 5C should implement expiring stock holds, precise authoritative release and reallocation rules, and an operator recovery path for paid stock exceptions. Test races and retry behavior against PostgreSQL. Abandoned coupon holds currently require verified Stripe cancellation before returning capacity.
- The configured production build generated all 17 static pages. The complete Chrome suite passed all five journeys. Standalone TypeScript validation passed after the build finished regenerating route types.

## Phase 5C inventory checkpoint

- Inventory semantics are available units in `products.inventory_count` and held units in `reserved_count`. Existing balances become available units. Historical Phase 5B attempts keep their guarded payment-time allocation path.
- Implemented transactional holds, guarded capture and release, staff-run expiry reconciliation, and administrative stock protections. The original 82 tests, ESLint, and TypeScript passed after these changes. New concurrency tests, migration checks, browser coverage, and PostgreSQL verification are tracked in the next checkpoint.

### Phase 5C verification

- Reproduced the Phase 5B gap in an isolated copy of commit `793a7fb`. Two real checkout route calls using real SQLite and a mocked Stripe boundary each returned an intent for the same one-unit product.
- The final SQLite full suite passed 93 tests across 11 suites. Six Chrome journeys passed against a configured production build. ESLint, TypeScript, both Prisma schema validations, and Git diff checks passed. The additive SQLite migration preserved a synthetic legacy order, its checkout attempt, and existing inventory. SQLite integrity and foreign keys checked clean, and a negative stock write was rejected.
- Started a disposable PostgreSQL 17.12 instance on loopback and ran `npm run test:stock:postgres`. This applies the actual migrations, preserves synthetic Phase 5B records across the upgrade, and exercises the stock, coupon, webhook, and worker paths on PostgreSQL. All 23 PostgreSQL integration cases passed. The suite uses independent backend connections for last-unit contention, rejects out-of-range database writes, and forces a PostgreSQL deadlock to verify bounded retry with the correct final balances.
- Real Stripe verification remains blocked by placeholder credentials. Stripe calls were mocked, and webhook signature checks used signed synthetic events. Deployment still needs an approved cleanup scheduler, staging validation, exception monitoring, and staff payment remediation.

## Phase 5D dependency security

Base `e5358ba8971e2b9905f39882cb712da9e520be11` was verified against `origin/feature/phase5c-inventory-concurrency`. Work was performed on `feature/phase5d-dependency-security`. The dependency audit release blocker is resolved for the lockfile below. The overall production release remains blocked.

### Advisory ledger

Registry audit snapshot taken 2026-12-08 with npm 11.21.3. Counts are npm package nodes, including affected ancestors and the highest severity assigned to each node. The ledger lists direct advisory records separately, so its rows and severities do not sum to the npm node counts.

| Scope | Critical | High | Moderate | Low | Info | Total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Full before | 1 | 5 | 17 | 0 | 0 | 23 |
| Production before | 0 | 4 | 6 | 0 | 0 | 10 |
| Full after | 0 | 0 | 0 | 0 | 0 | 0 |
| Production after | 0 | 0 | 0 | 0 | 0 | 0 |

All advisory roots were transitive. Production package paths include Prisma CLI configuration and Sentry build tooling. The audit found no evidence that untrusted application requests reach the affected CLI or bundler code. The Vitest, Vite, ESLint, and cross-spawn findings concerned development/test tooling. The listed Windows cross-spawn behavior was outside the verified Linux CI and macOS local command paths. All affected versions were remediated regardless of reachability.

| Package and installed version | Advisory | Severity | Vulnerable range | Resolution in lockfile |
| --- | --- | --- | --- | --- |
| `@vitest/mocker` 4.1.11 | [GHSA-qxg6-89mg-rqv8](https://github.com/advisories/GHSA-qxg6-89mg-rqv8) | moderate | `>=2.1.0-beta.7 <4.1.12` | 4.1.12 via Vitest |
| `@vitest/mocker` 4.1.11 | [GHSA-xp26-3454-mjgp](https://github.com/advisories/GHSA-xp26-3454-mjgp) | moderate | `>=4.1.11 <4.1.12` | 4.1.12 via Vitest |
| `cross-spawn` 7.0.6 | [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) | critical | `>=7.0.0 <7.1.0` | 7.1.2 via lint tooling |
| `cross-spawn` 7.0.6 | [GHSA-m6qr-m48x-3xhh](https://github.com/advisories/GHSA-m6qr-m48x-3xhh) | high | `>=7.0.4 <7.1.0` | 7.1.2 via lint tooling |
| `cross-spawn` 7.0.6 | [GHSA-w3gc-668g-rf8f](https://github.com/advisories/GHSA-w3gc-668g-rf8f) | high | `>=7.0.0 <7.1.1` | 7.1.2 via lint tooling |
| `deepmerge-ts` 7.1.5 | [GHSA-ggr8-5vv4-36mx](https://github.com/advisories/GHSA-ggr8-5vv4-36mx) | high | `<8.0.0` | 8.0.0 scoped to Prisma config |
| `effect` 3.21.0 | [GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw) | high | `<=3.22.0` | 3.22.1 scoped to Prisma config |
| `glob` 13.0.7 and 7.2.3 | [GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c) | moderate | `>=13.0.5 <=14.0.5` | 14.0.6 scoped to Sentry bundler. ESLint 9 removed the older glob chain. |
| `glob` 13.0.7 and 7.2.3 | [GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) | moderate | `<=14.0.5` | 14.0.6 scoped to Sentry bundler. ESLint 9 removed the older glob chain. |
| `minimatch` 10.2.6 | [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) | moderate | `>=7.0.0 <11.0.1` | 11.0.11 via updated Sentry and lint paths |
| `minimatch` 10.2.6 | [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4) | moderate | `>=7.4.0 <=11.0.7` | 11.0.11 via updated Sentry and lint paths |
| `vite` 8.2.2 | [GHSA-698v-4r3x-3vcv](https://github.com/advisories/GHSA-698v-4r3x-3vcv) | moderate | `>=8.2.0 <=8.2.3` | 8.4.2 via Vitest tooling |
| `vite` 8.2.2 | [GHSA-r825-w8mm-5pxw](https://github.com/advisories/GHSA-r825-w8mm-5pxw) | moderate | `>=8.2.0 <=8.2.3` | 8.4.2 via Vitest tooling |
| `vite` 8.2.2 | [GHSA-587h-7wmj-h5pm](https://github.com/advisories/GHSA-587h-7wmj-h5pm) | high | `>=8.2.0 <=8.2.3` | 8.4.2 via Vitest tooling |
| `vite` 8.2.2 | [GHSA-9jrq-w75r-8gcw](https://github.com/advisories/GHSA-9jrq-w75r-8gcw) | low | `>=8.2.0 <=8.2.3` | 8.4.2 via Vitest tooling |
| `vite` 8.2.2 | [GHSA-rq7h-c2jc-7f22](https://github.com/advisories/GHSA-rq7h-c2jc-7f22) | moderate | `>=8.2.0 <=8.2.3` | 8.4.2 via Vitest tooling |
| `vite` 8.2.2 | [GHSA-vfpm-58rq-9qcg](https://github.com/advisories/GHSA-vfpm-58rq-9qcg) | moderate | `>=8.2.0 <=8.2.3` | 8.4.2 via Vitest tooling |

Updates include Sentry and its bundler to 10.78.0, ESLint 8.57.1 to 9.39.5, TypeScript ESLint parser and plugin 8.69.0 to 8.75.0, Vitest and its mocker 4.1.11 to 4.1.12, and the transitive fixes above. Removed unused `jsonwebtoken`, `@types/jsonwebtoken`, `@eslint/compat`, and the `@types/bcryptjs` stub. Moved React and Node type packages to dev dependencies and aligned `@types/node` to 24.19.4. `npm ls --all` reported a healthy tree with one installed version each of React and React DOM. `npm outdated` was used to identify available updates and major upgrade boundaries. See [override compatibility and review](ARCHITECTURE.md#runtime-and-dependency-trust).

### Verification

| Command or check | Result |
| --- | --- |
| `node --version`, `npm --version` | 24.23.0 and 11.21.3. Node binary checksum matched the official distribution. |
| `npm run security:lockfile` | 684 registry tarball entries checked. All had SHA-512 integrity. |
| `npm ci --ignore-scripts --no-audit --no-fund`, `npm run prisma:generate` | Passed in an isolated checkout. |
| `npm run lint`, `npx --no-install tsc --noEmit --incremental false` | Passed. |
| `npm test` | 93 tests in 11 files passed. |
| `npm run test:e2e` | Configured `npm run build` passed inside the runner, then six Chrome journeys passed. |
| `npm run prisma:generate -- --schema prisma/schema.postgresql.prisma`, `npm run build` | PostgreSQL-targeted build passed against a migrated disposable PostgreSQL 17.12 schema. A product query and static page generation succeeded using synthetic app configuration. The preliminary placeholder-connection build emitted a database warning, which was absent in the connected build. |
| `npx --no-install prisma validate --schema prisma/schema.prisma` and `npx --no-install prisma validate --schema prisma/schema.postgresql.prisma` | Both passed with fixture connection strings. |
| `npm run test:stock:postgres` | 23 tests on real disposable PostgreSQL 17.12 passed, including migrations, legacy records, contention, and forced deadlock recovery. |
| `sqlite3 <fixture-db> < prisma/stock_reservations_sqlite.sql` and SQLite integrity/foreign-key checks | Additive migration preserved one synthetic legacy order and product stock of two available and zero reserved. Integrity returned `ok`. No foreign-key violations. Negative stock was rejected. |
| `npm audit --json`, `npm audit --omit=dev --json` | Both passed after remediation. Initial exit 1 reflected reported advisories. |
| `npm sbom --package-lock-only --omit=dev --sbom-format=cyclonedx` | Generated a local CycloneDX 1.5 inventory of 279 production components. |
| `git diff --check` and changed-file secret review | Passed. CI credentials are synthetic loopback fixtures. |

Existing warnings are tracked for `next lint`, the unsupported ESLint 9 package, Sentry CLI and client configuration deprecations, Prisma's package-based configuration, Vite's future config loader, webpack cache serialization, and conflicting terminal color environment settings in the browser runner. Keep runtime and toolchain maintenance scheduled for 2027-01-15.

### GitHub setup and remaining release gates

All three hosted jobs passed on implementation checkpoint `26f27a1548ffdb97e50db44a86f82c08ae4f5c47` on Ubuntu 24.04. This documentation-only follow-up records that evidence and the connected local PostgreSQL build. [Hosted Actions run](https://github.com/Rishabh-377/SHOP/actions/runs/48117845479)

At the Phase 5D checkpoint, Actions were enabled while the repository was private. The vulnerability-alert status endpoint reported alerts disabled. The default branch is the recovery `main`. A repository administrator can enable alerts in **Settings → Advanced Security → Dependency graph → Enable**, then **Dependabot alerts → Enable** and **Dependabot security updates → Enable** after reviewing the update targets. Version updates need the configuration on the default branch. This feature-branch configuration targets Phase 5D. When it is approved for promotion, update or remove `target-branch` to match the intended maintenance branch. GitHub's dependency review feature for private repositories requires GitHub Code Security. Keep the npm audit gates and review lockfile diffs manually on plans without it. [Dependabot configuration](https://docs.github.com/en/code-security/how-tos/secure-your-supply-chain/secure-your-dependencies/configure-version-updates) · [Dependency review availability](https://docs.github.com/en/code-security/supply-chain-security/understanding-your-software-supply-chain/about-dependency-review)

Real Stripe test-mode verification requires matching test credentials and reachable test webhook delivery. Release still requires a cleanup scheduler, delivery and alert checks, a paid-exception and refund runbook, registration mailbox verification, distributed rate limiting, and legacy guest-order recovery. No production service or customer data was used.

## Phase 5E payment staging

Base `99c665508ac02da9292b68a1371e80b7cb81e62e` was verified against the private origin before creating `feature/phase5e-staging-payments`. At intake, the working tree was clean. Local configuration had Stripe placeholders, no monitoring DSN, and no installed or authenticated Stripe CLI. No live or public resource was used.

### Integration assessment

SHOP creates PaymentIntents idempotently from immutable integer-cent snapshots. Stripe Elements confirms the payment and returns the browser to a status page. Only the verified server-side payment path can create the paid order. The endpoint accepts signed, mode-matching `payment_intent.succeeded`, `payment_intent.payment_failed`, and `payment_intent.canceled` events. The checkout attempt governs ownership, pricing, stock and coupon reservations. The protected cleanup POST and staff action use the same lease-based service. A staff recovery action can link a verified intent to an expired attempt. Refund state transitions, a durable disposition workflow, and an approved scheduler and alert route are absent.

The [staging runbook](../guides/STAGING_PAYMENTS.md) covers setup, account isolation, Stripe forwarding, both storefront purchase paths, scenario labels, scheduler supply and metrics, staff cases and the sandbox refund rehearsal. The fixture harness generates database, session, webhook, cleanup, and test-login configuration in a fresh temporary directory and uses the same Prisma migrations as PostgreSQL staging. Each run is independent. Stop closes the app and cluster and removes the session file.

### Verification

| Command | Result |
| --- | --- |
| `npm run security:lockfile`, `npm ci --ignore-scripts --no-audit --no-fund`, `npm run prisma:generate` | Passed with Node 24.23.0 and npm 11.21.3 in an isolated copy. |
| `npm run lint`, `npx --no-install tsc --noEmit --incremental false` | Passed. Corrected an initial Sentry type import before the successful rerun. |
| `npm test` | 105 tests passed in 13 files. Phase 5D had 93 in 11. |
| `npm run test:e2e` | Six Chrome journeys passed against a production-mode build and isolated SQLite. |
| `npm run test:stock:postgres` | 27 tests passed on real disposable PostgreSQL 17.12 against the actual migration chain. Test Stripe responses were simulated. This includes concurrent capture and cancellation, deadlock retry, staff recovery identity validation, and a signed synthetic refund event with no payment state or stock change. |
| `npx --no-install prisma validate --schema prisma/schema.prisma` and the equivalent command for `prisma/schema.postgresql.prisma` | Both passed with fixture URLs. |
| `npm run staging -- start --fixture` | Clean PostgreSQL setup, explicit client generation, migrations, synthetic seed, production build, loopback startup, shutdown and session-file removal passed. |
| `npm run staging -- smoke "$SHOP_STAGE_SESSION"` | Real HTTP and database smoke passed. Unauthorized cleanup returned 404, concurrent authorized calls claimed once, provider failure retained a hold, and a locally signed duplicate cancellation released stock and coupon capacity once. |
| `npm run staging -- cleanup "$SHOP_STAGE_SESSION"` and `npm run staging -- status "$SHOP_STAGE_SESSION"` | Two local cleanup ticks 60 seconds apart returned success. Status showed zero open or expired holds after the fixture ended. One failed provider lookup generated a safe correlated warning. No persistent scheduler was installed. |
| SQLite additive migration against Phase 5B fixture | After creating an empty temp file, Prisma prepared the older schema. Applying the stock SQL retained one legacy order and attempt and two available units, with zero reserved. SQLite returned `ok`, no foreign-key rows, and a constraint failure for a negative update. |
| `npm audit --json`, `npm audit --omit=dev --json` | Both exit zero with no advisories. The dependency graph is unchanged. |
| `git diff --check` and changed-file credential scan | Passed. Commits contain placeholders or generated synthetic fixture values only. |
| Hosted GitHub Actions | All three jobs passed on implementation checkpoint `365a0541b065d0ead823c7ba9467dd5b257dd6ae` on Ubuntu 24.04. The following commit only records documentation and evidence. [Hosted CI run](https://github.com/Rishabh-377/SHOP/actions/runs/48124084191) |

Known tool warnings remain from Next's lint command, inactive ESLint line, Prisma's package-based configuration, Vite's future config loader, Sentry client convention, and browser terminal-color configuration. They did not fail verification.

### Critical release gates

| Gate | Status | Evidence or missing prerequisite |
| --- | --- | --- |
| Local isolation, migration and fixture smoke | VERIFIED | Clean run, verified against the production-mode app with PostgreSQL 17.12. |
| Real authenticated and guest purchases, decline and retry, 3DS, closed-browser success and Stripe cancellation | BLOCKED | Requires dedicated sandbox keys, Stripe CLI authentication and signed delivery. Local simulated cases do not qualify. |
| Real provider duplicate, delayed and retry delivery | BLOCKED | Requires sandbox access and authorized registered endpoint evidence for provider-managed retries. Local tests verified signed synthetic 503, retry, same-intent order deduplication, and concurrency. |
| Staff PaymentIntent recovery and exception procedures | IMPLEMENTED BUT UNVERIFIED | Recovery service passed synthetic Stripe and PostgreSQL validation. Real staff recovery and case disposition rehearsal remain open. |
| Stripe sandbox refund | BLOCKED | Requires a completed synthetic Stripe purchase. Signed synthetic refund forwarding was acknowledged without app changes. |
| In-app refund handling and reconciliation acknowledgment | NOT IMPLEMENTED | Phase 6 scope or an approved separate operational feature. SHOP does not issue refunds automatically. |
| Production cleanup scheduling | NOT IMPLEMENTED | Local ticks passed. Hosting capacity, authenticated scheduler, deadline, and rollout approval remain open. |
| Operational alerts | BLOCKED | Local structured signals and telemetry filtering verified. No approved external alert destination. |
| Mailbox verification, password reset, distributed rate limiting, customer profile/address editing, legacy guest recovery | NOT IMPLEMENTED | See [Phase 5E handoff](../product/ROADMAP.md#phase-5e-handoff) for precise requirements. |

Resume by configuring the isolated Stripe sandbox from the runbook, then record redacted evidence for both checkout paths, retries, an expired intent and a sandbox refund. Rehearse alerts using a separate approved test project. Local privacy evidence covers the new operational signals and the private-route Sentry filter. A whole-app log review remains open for older generic error loggers. Production remains on hold.

### Apple Silicon PostgreSQL startup follow-up

Homebrew PostgreSQL 17.12 reproduced the postmaster multithreading fatal error in a disposable cluster with locale variables absent. The same binaries started and answered a SQL query with each of `C`, `en_US.UTF-8`, and `C.UTF-8` set explicitly. The previous launcher omitted these variables from its child environment even when the parent shell exported them. The launcher now sets the portable `C` locale on its PostgreSQL children and retains its separate, limited environment for other subprocesses.

Verified sandbox-mode launcher startup under Node 24.23.0 with parent locale variables unset. PostgreSQL started, all three Prisma migrations applied, and SHOP served HTTP 200. A second disposable launch against the occupied port printed PostgreSQL's bind failure and the log path while the running app continued serving HTTP 200.

A guest storefront checkout created a USD 19.00 Stripe sandbox PaymentIntent after the fixture coupon. The browser automation stopped at Stripe Elements entry. Confirming that same intent through the Stripe sandbox API with `pm_card_visa` succeeded. The running webhook created the paid order, and `verify-payment` confirmed amount, ownership, snapshot lines, stock capture, coupon usage, and no reconciliation exception. This verifies the gateway and webhook path. Full browser payment entry and signed-in checkout remain open.

### Payment completion checkpoint after credential exposure

The owner reported the prior sandbox API and webhook signing secrets exposed. The local values matched the previous launcher session. Staging and its disposable PostgreSQL process were stopped gracefully with the database directory preserved. No new Stripe operations were sent using those credentials. Follow the [rotation steps](../guides/STAGING_PAYMENTS.md#resume-after-sandbox-credential-exposure) before resuming.

| Scenario | Result |
| --- | --- |
| Guest purchase, signed webhook, amount, ownership, stock, coupon and order lines | Real Stripe sandbox verified and API verified in the preceding run for USD 19.00. Browser intent creation passed and Stripe Elements entry remained unverified. |
| Complete browser payment, signed-in payment, order history for that real payment and cross-customer denial for that order | Blocked on replacement credentials. The browser fixture suite separately covers order ownership, logout revocation and cart behavior. |
| Decline, retry, 3DS and payment after closing the browser | Blocked for real Stripe. Failed-event handling, retry and idempotency have local evidence. |
| Intent cancellation, expiry cleanup, stock and coupon release, duplicate and delayed signed deliveries | Locally simulated through HTTP fixtures and the real PostgreSQL suite. Real follow-up remains blocked. Registered endpoint retries require an approved test endpoint. |
| Sandbox refund | Blocked. A signed fixture refund was acknowledged without updating order state or inventory. Application refund accounting is not implemented. |
| Webhook signature, amount and currency checks | Locally simulated. Invalid signatures and mismatched amounts or currencies are rejected or reconciled without creating a paid order. |

Added a launcher regression that sets conflicting parent locale values and verifies the child locale, credential isolation, and surfaced PostgreSQL FATAL/HINT details. PostgreSQL safety checks remain enabled.

Verification on Node 24.23.0 passed with 106 automated tests across 14 files, six production-mode Chrome journeys, and 27 integration tests on disposable Homebrew PostgreSQL 17.12. With the parent locale unset, the committed launcher applied all three migrations, passed the offline cleanup smoke, and stopped cleanly. ESLint, TypeScript, the production build, Git diff checks, and both npm audits passed. Both audits reported zero findings. The staged changes and inspected launcher log contained no configured Stripe secrets or matching credential signatures. The inspected log scope does not cover the owner's screenshots.

All three hosted jobs passed on launcher checkpoint `490b8006f67dd403667b576ede70f65908638b56`, including both Prisma schema validations. This follow-up records evidence only. [Hosted CI](https://github.com/Rishabh-377/SHOP/actions/runs/48202418947)

## Phase 5E.1 commercial demo

- Verified the Phase 5E base and branched from `2e2f889`. The pre-existing `next-env.d.ts` change remains local.
- Repaired the actual `prisma/dev.db` using the existing additive SQLite Phase 5B and 5C SQL after a verified private backup. Prisma diff identified missing checkout tables, stock columns and indexes. All original table rows compared equal to the backup, including seven products and three users, before credential rotation. Integrity and foreign key checks passed.
- Rotated the sole local administrator in place after a separate verified backup. The retained staff account ID preserves audit linkage. The previous email can no longer match the session or login lookup.
- Commercial demo, functional repairs, browser evidence and final verification are in progress. Real Stripe verification still requires replacement sandbox credentials.

Commercial demo startup, a synthetic retail catalog, six customer identities, and eight synthetic order records are implemented. The actual development administrator authenticated in Chrome after rotation. Offline checkout, searchable storefront, admin category and coupon tools, and saved addresses are implemented. Full verification and the remote checkpoint are in progress.

### Phase 5E.1 verification and handoff

- The repaired development site restarted cleanly on port 3000. Chrome reopened the dashboard with the rotated administrator and verified Overview, Products, Orders, Customers, Categories, and Coupons at 390px. The old email no longer maps to the preserved staff account ID. The recovery copies at `~/.local/share/shop-demo/backups/` are byte-identical to the verified pre-upgrade and pre-rotation copies and passed SQLite integrity and foreign-key checks.
- The SQLite demo on port 3100 has 56 seeded products in eight categories, six synthetic customers, one separate demo administrator, and eight labeled sample orders. Six are marked sample paid, one pending, and one cancelled with failed payment. The additional archived product was created by Chrome during QA. Reseeding retained the existing records and added the new product photos only to matching demo placeholders.
- Chrome exercised search, category filtering, product details, cart quantity, a valid coupon and authoritative totals, disabled payments, private order history, cross-customer denial, admin login and denial, inventory editing, listing creation and edits, archival, coupon and category edits, and saved address creation and removal. Public routes and custom 404s were probed, and the storefront had no horizontal overflow at 375, 390, 430, 768, 1024, 1280, 1440, and 1920px. This was workflow verification, with a broader keyboard and assistive technology audit still open.
- Local regression on Node 24 passed 108 automated tests, eight Chrome tests, and 27 real PostgreSQL integration tests. ESLint, TypeScript, both Prisma schema validations, SQLite and PostgreSQL production builds, fixture staging smoke, Git diff checks and the credential review passed. Both npm audit scopes had zero findings after dependency cleanup.
- Removed the unreferenced `DeleteProductButton` and `cn` helper and its unused direct `clsx` and `tailwind-merge` dependencies. Admin listing edits preserve stock independently of metadata edits. All credential and database output stays ignored or outside the checkout.
- Release gates remain for fresh Stripe credentials and real payments, refunds, scheduler and alert delivery, mailbox verification and password recovery, distributed rate limiting, and legacy guest-order recovery. Demo and development checkout provide quote review only. Browser wishlist persistence remains separate from the saved account preference count.
- All three [hosted checks](https://github.com/Rishabh-377/SHOP/actions/runs/48206280486) passed on application and lockfile checkpoint `75fb6ef9ac118f940216d3db8b82f1e6e14ccb77`. Keyboard activation and visible focus passed in the mobile menu with reduced motion enabled, and all distinct active demo image URLs returned HTTP 200. Ports 3000 and 3100 were both serving at handoff.

## Phase 5F customer accounts

- [x] Branch `feature/phase5f-customer-accounts` from verified Phase 5E.1 checkpoint `9349f932eb3996db22fb30eb5a4e2fb6255301af`.
- [x] Implement customer verification, recovery, profile and security settings, shared throttling, saved address editing, account wishlist and scoped guest recovery.
- [x] Stop both local launchers, verify owner-only pre-migration SQLite backups, and apply the additive development migration.
- [x] Verify PostgreSQL migration and concurrent limits with independent database connections.
- [x] Verified no changes to pre-existing values across 13 tables in each upgraded local SQLite database before QA writes. Both backups and upgraded databases passed integrity and foreign-key checks.
- [x] Ran locked Node 24 verification. `npm run security:lockfile`, `npm ci --ignore-scripts`, Prisma generation and validation, lint, TypeScript, 121 Vitest tests, eight Chrome regressions, 40 PostgreSQL tests, and both npm audit scopes passed. The production-mode SQLite build and disposable PostgreSQL staging build passed. Existing Next.js, Sentry, Vite and Prisma toolchain deprecations remain.
- [x] Verified actual development registration, private mail capture, verification, mobile profile, shipping address editing, cross-browser wishlist and reset revocation in Chrome. Verified demo order history and customer isolation, and scoped guest transfer and replay denial in disposable PostgreSQL staging.
- [x] Implementation commit `367f9257d8a789fe974685509003837cd9b810f5` matched GitHub. All three [hosted CI jobs](https://github.com/Rishabh-377/SHOP/actions/runs/48209864569) passed. This handoff update changes documentation only.
- [ ] Verify hosted mail delivery, ingress configuration and real Stripe tests before release. Continue with a validated evidence model before enabling historical guest claims.

### Phase 5F release gates

| Gate | Status | Evidence |
| --- | --- | --- |
| Customer identity, account resources, and shared database throttling | VERIFIED | Locked tests and synthetic Chrome scenarios, including independent PostgreSQL connections. Captured new-mailbox confirmation and the old-mailbox security notification. |
| SQLite upgrades and commercial demo | VERIFIED | Protected pre-upgrade copies, row comparisons, integrity and foreign keys; 56 active products, eight categories, six seeded customers, and eight sample orders. |
| Scoped guest code | VERIFIED | Disposable PostgreSQL and Chrome transfer, wrong-order denial and replay denial. |
| Production mail and ingress | IMPLEMENTED BUT UNVERIFIED | Requires a synthetic test on the configured HTTPS mail adapter and trusted ingress. Review mail delivery failure and retry operationally. |
| Saved shipping address in live Stripe sandbox | BLOCKED | Use replacement sandbox credentials before verifying a real payment with the address selector. |
| Legacy guest claims and billing defaults | NOT IMPLEMENTED | Require independent evidence and an audited staff procedure for legacy claims. The current model supports shipping defaults. |

## Phase 6 commerce operations

Working branch: `feature/phase6-commerce-operations` from verified Phase 5F `b33f23e23646916d697f2ea558fa71c2d6e8ff40`.

- [x] 6A: refund ledger, guarded approval, provider reconciliation and financial summaries. Five isolated SQLite scenarios and all 45 PostgreSQL integration tests passed. Stripe approval is sandbox-only and disabled by default.
- [x] 6B: item-level customer and guest returns, protected merchant review and separate inventory disposition. Eight commerce SQLite scenarios and 48 PostgreSQL integration tests passed, including concurrent approval and restocking.
- [x] 6C: guarded fulfillment, manual tracking and private staff notes, bounded merchant queues, and independent review of immutable reconciliation cases. Verified 38 targeted SQLite tests and 50 PostgreSQL integration tests.
- [x] 6D: scheduler endpoint and heartbeat, bounded payment recovery, production-mode demo, and migrated actual local SQLite databases.
- [x] Created verified owner-only pre-upgrade backups at `~/.local/share/shop-demo/backups/phase6-pre-upgrade-*.db`. Compared the original column values across 16 existing tables in each database before browser QA and confirmed integrity and foreign keys.
- [x] Verified 132 locked Vitest tests, 10 Chrome browser regressions, and 51 PostgreSQL integration tests. Lint, TypeScript, both Prisma schema validations, SQLite production build, lockfile check and both npm advisory scopes passed. Production-mode local demo and development responded on loopback.
- [x] Ran the PostgreSQL staging production build and signed fixture smoke. Verified the private maintenance endpoint denies anonymous calls, reports a missing heartbeat, and reports healthy after a synthetic run. All eight PostgreSQL migrations applied.
- [x] Verified protected demo Chrome histories, a synthetic refund created and approved in a disposable demo copy, and owner-only demo mail capture. The actual demo still has its original catalog, users and orders, with only the planned seeded sample transactions. Confirmed test-owned app and PostgreSQL processes stopped.
- [x] Implementation commit `f37846c7968f3c50ed29044b185c63c0c45080f8` matched GitHub. All three [hosted Actions jobs](https://github.com/Rishabh-377/SHOP/actions/runs/48249070840) passed. The final handoff changes documentation only.
- [ ] Production gates: rotated Stripe sandbox checkout and refunds, approved scheduler and external alert delivery, deployment return and staff approval policy.
- Existing Stripe handler verifies signed events and only processes PaymentIntent lifecycle events. Orders hold immutable totals and paid stock capture. The previous schema has no refund, return, or shipment history.
- Production remains on hold. No rotated Stripe credential evidence was supplied for this phase.

## Phase 7 merchant management

Branch: `feature/phase7-merchant-management`, based on the verified Phase 6 merge into main at `1d28fc802815dd9c56a84b85f8ad74c9f5848a2a`.

- [x] 7A Staff permissions, provisioning and revocation. Privileged MFA remains gated.
- [x] 7B Analytics and scoped CSV exports. Verified 142 automated tests, 55 PostgreSQL tests and the production Chrome analytics and download scenario.
- [x] 7C Catalog import, stock thresholds and inventory ledger. Verified 145 automated tests, 57 real PostgreSQL tests, three focused production Chrome checks and SQLite migration on protected copies. Apply and verify both actual databases after 7E.
- [x] 7D Protected customer directory, captured purchase and successful refund totals, five deterministic segments and support links. Verified 146 automated tests, 58 real PostgreSQL tests and three focused production Chrome checks.
- [x] 7E Store settings, redacted merchant activity and local demo verification. PR integration checks are recorded separately.
- Baseline audit: `src/lib/auth.ts` checked the ADMIN role and email but lacked a revocation version. Merchant pages and mutations broadly trusted that role, with separate actor checks in refunds, fulfillment, returns and reconciliation. Existing hosted payment, mail and monitoring gates remain open.

### 7A resume checkpoint

- Ported page and mutation authorization to the centralized role matrix. Added transaction-level permission checks for payments, returns, shipment and reconciliation.
- Added owner-only staff creation, activation, disable/reactivate, role changes and revocation. Temporary passwords require rotation before merchant access. Added separately protected synthetic staff fixtures.
- Verified 138 locked automated, 11 Chrome, and 54 PostgreSQL tests, including stale or disabled sessions, independent demo and sandbox refund approval, and concurrent owner deactivation. Lint, TypeScript, schema validation, SQLite and PostgreSQL fixture builds and both npm audits passed.
- Backed up both local SQLite databases in `~/.local/share/shop-demo/backups/phase7a-pre-upgrade-*.db`. Verified that the original columns and rows of all 26 tables per database were identical after additive migration. Integrity and foreign keys passed. The subsequent demo seed created five synthetic staff in a separate protected credential file and preserved the existing owner credentials.
- All three [hosted 7A jobs](https://github.com/Rishabh-377/SHOP/actions/runs/48333128739) passed for `233e275`. All three [hosted 7B jobs](https://github.com/Rishabh-377/SHOP/actions/runs/48334366000) also passed for `3799912`.
- Privileged TOTP and recovery codes remain a production release gate.

### Phase 7 verification

- Base: `1d28fc802815dd9c56a84b85f8ad74c9f5848a2a`. Separate implementation checkpoints: 7A `233e275`, 7B `3799912`, 7C `88494f7`, and 7D `bebdcf7`.
- The remaining 7E checkpoint includes owner-managed store settings, a redacted merchant activity view, validated image sources, larger synthetic sample histories and native customer form rendering.
- `npm test`: 147 tests. `npm run test:e2e` with Chrome on loopback: 15 tests, including native registration and revocation, merchant permission boundaries, catalog and threshold changes, analytics exports, customer order linking, and mobile settings and activity.
- `npm run test:stock:postgres` with disposable PostgreSQL 17.12: 59 tests. Tests applied actual migrations and checked concurrency, reporting and data isolation. Both `prisma validate` commands passed. The SQLite production build passed via the browser runner. The production-mode PostgreSQL launcher built and the loopback signed fixture smoke passed.
- `npm run lint`, `npx --no-install tsc --noEmit --incremental false` and `npm run security:lockfile` passed. The audit of all dependencies and production-only dependencies reported zero findings. Tooling emitted existing Prisma configuration, Vite, Next lint and Sentry deprecation warnings. Production-mode browser fixture mail remains unconfigured.
- Protected backups and a comparison immediately after migration preserved every original column value and row in all 26 tables on both local SQLite databases. Integrity and foreign key checks passed. Opening balances matched available and reserved quantities. The user change to `next-env.d.ts` stays outside Phase 7 commits.
- Dashboard benchmark with 1,000 captured fixture orders, 250 synthetic customers and one catalog item. Chrome on the local Apple Silicon Mac with disposable PostgreSQL, 15 warm sequential DOMContentLoaded navigations per page. Analytics p50/p95 52/61 ms, returning customers 29/42 ms and activity 16/24 ms. Includes browser navigation and server time over loopback. No concurrency or production network latency measured.
- Both actual localhost launchers passed Chrome storefront and protected-route checks. The commercial demo also passed owner settings, analytics, inventory, frequent-customer and activity views and Analyst access denial.
- [Hosted 7D CI](https://github.com/Rishabh-377/SHOP/actions/runs/48337013860) passed. GitHub canceled the earlier 7C run when the next checkpoint was pushed to the same branch.
- Remaining gates: privileged MFA and recovery, rotated Stripe sandbox checkout and refunds, approved mail and order-notification delivery, scheduler and monitoring, and hosted identity and recovery rehearsal. Accurate existing demo photos and clearly labeled placeholders were retained.

## Phase 7.1 dependency maintenance

- Verified GitHub `main` at `75e513813532d78a8eb024208f1e08cd78b392b7`. Created `fix/phase7.1-dependency-maintenance` in a separate worktree. The original checkout retained its user change to `next-env.d.ts` and its recovery refs.
- Dependabot version updates follow the default branch. Existing schedules, limits and groups were retained. Prisma CLI and client minor and patch updates share the database group. A reviewed migration handles major upgrades. Reviewed GitHub's documented options and validated the YAML and intended rules with Ruby.
- Pinned Node 24.24.0 and raised the Node engine minimum. Verified the official download's SHA-256. npm remained 11.21.3. The resolved npm package graph and overrides stayed identical. Both Prisma packages remain 6.19.3 pending an owner-reviewed migration. [Maintenance assessment](DEPENDENCY_MAINTENANCE.md)
- Passed `npm run security:lockfile` for 682 registry entries, `npm ci --ignore-scripts --no-audit --no-fund`, `npm run prisma:generate`, both `prisma validate` commands, and `npm ls --all`.
- Passed `npm test` with 147 tests, `npm run test:e2e` with 15 Chrome tests and its SQLite production build, and `npm run test:stock:postgres` with 59 tests against disposable PostgreSQL 17.12. `npm run staging -- start --fixture` passed PostgreSQL client generation, all 11 migrations and the PostgreSQL production build. The signed fixture smoke passed and the launcher stopped the disposable cluster.
- Passed `npm run lint`, `npx --no-install tsc --noEmit --incremental false`, Git diff checks and a redacted credential-signature review of the staged patch. `npm audit --audit-level=low` and `npm audit --omit=dev --audit-level=low` each reported zero vulnerabilities.
- Existing warnings include Prisma's package configuration, Vite's future native config loader, Next's lint command, ESLint 9 support, and deprecated Sentry CLI and client configuration. Browser fixtures have no external mail delivery. These checks ran with isolated databases and loopback payment fixtures.
- GitHub showed no open Dependabot PRs or repository deployment integrations in the inspected APIs. Automatic security fixes were already disabled. Owner review remains required for repository security settings and the dedicated Prisma migration.

## Phase 7.2 controlled Prisma 7 migration

- Verified PR #11 merged at `207f059f497ea0c083c2c4c2c8530602ea17d324`. Created `feature/phase7.2-prisma7-migration` in a separate worktree with Node 24.24.0.
- Prisma CLI, client and both adapters use 7.10.1. The install uses locked npm packages and explicit source compilation of the SQLite native addon. Separate CLI configs select the provider. Preserve the `effect` override for GHSA-7589-6fvf-x4pw. Removed the obsolete Prisma 6 deepmerge override.
- A SQLite regression showed that a normal update could enter a competing transaction and be rolled back. The adapter now queues normal statements outside interactive transactions, covered by a rollback isolation test. The PostgreSQL adapter sets the pool search path to the same validated schema Prisma uses for generated queries, which keeps existing raw SQL scoped correctly.
- Copied both SQLite files with the SQLite backup API and verified integrity, foreign keys, typed reads from 17 models, and exact schema and row comparisons across 28 tables per file. Both actual local launchers, `db:check` and `db:upgrade` were exercised against these copies. The owner and restricted Analyst signed in in Chrome, and all 12 protected demo credentials matched their stored hashes. The explicit Prisma demo seed also passed against the copy. The original local databases were opened read-only.
- A Prisma 6 fixture populated with protected synthetic PostgreSQL records had no pending migrations under Prisma 7. Before-and-after dumps matched byte-for-byte, including migration history. The fresh staging launcher applied all 11 existing migrations and passed signed loopback checkout recovery. The existing migration SQL stayed identical.
- Passed 148 automated, 15 Chrome, and 60 PostgreSQL tests including the added rollback isolation scenario. Passed both schema validations and production builds, ESLint, TypeScript, locked installation, lockfile integrity, and production and full npm audits. Both audit scopes reported zero vulnerabilities.
- Existing browser fixture mail warnings and Prisma generated-module format warnings remain. The native SQLite install uses the existing Node toolchain and an explicit build step. Production requires the existing payment and identity release gates, and a rehearsal of PostgreSQL pool budget and TLS with the approved deployment infrastructure.

### Phase 7.2 independent review corrections

- Integrated `main` at `464128bca90f48ada5a357876ee50a1e8af12d2a` in merge commit `722a757`. Kept the pinned Actions updates and React/React DOM 19.3.1 with updated type packages. Resolved the manifest and regenerated its lockfile while preserving Prisma 7.10.1 and all current security overrides.
- P1-01 reproduced on the reviewed commit using Prisma 7.10.1 and better-sqlite3 12.11.1. A real busy COMMIT left the write open, and the next acknowledged insert disappeared on disconnect. The replacement owns SQL termination. The new tests assert rollback after busy COMMIT and timeout, fail-closed behavior after injected start and rollback failures, and durable independent reads.
- P1-02 quotes the exact PostgreSQL schema in the startup search path and rejects URL options. The PostgreSQL regression creates separate case-distinct schemas and compares raw and generated reads from two distinct backend connections.
- P2-01 preserves retry limits and refuses automatic retries on SQLite `P2010`/`SQLITE_BUSY` or commit-time adapter timeouts. P2-02 restores `db:init` with private verified atomic publication. P2-03 checks provider at startup and exercises a SQLite → PostgreSQL → SQLite generation switch in one output directory.
- P2-04 includes `scripts/verify-prisma-rollback.cjs`. Both engine round trips verified new v7 writes from v6, unchanged historical migration checksums, integer financial snapshots, reservations, coupon use and identity timestamps. The protected original databases were outside the rehearsal.
- P3 clarifies the historical Prisma 6 notes and tracks Node’s generated-module warning for later focused maintenance.
- The merged graph passed 157 automated tests, 61 PostgreSQL tests, both schema validations, locked installation, ESLint, TypeScript, both npm audit scopes and lockfile provenance. Both audits reported zero findings.
- All 15 Chrome tests passed with the merged React versions and SQLite production build. Actual dev and commercial demo launchers passed Chrome smoke checks using protected copies. The PostgreSQL production staging build and signed loopback smoke passed. Disposable bootstrap, check, and upgrade passed, and a second initialization refused to overwrite the file.

### Phase 7.2 final rollback acceptance

- Used a separate checkout of verified pre-migration `main` at `464128bca90f48ada5a357876ee50a1e8af12d2a`, with its locked Prisma 6.19.3 dependencies. This is the operational fallback reference and includes the React and GitHub Actions maintenance merged after the earlier Phase 7.1 checkpoint.
- Ran `node scripts/verify-prisma-rollback.cjs /absolute/path/to/pre-migration/SHOP` on disposable SQLite and again with `SHOP_ROLLBACK_POSTGRES_URL` targeting disposable loopback PostgreSQL 17.12. Each run wrote fixtures under Prisma 6, read them and wrote a separate set under 7.10.1, then checked both full snapshots through a newly opened Prisma 6 client.
- Both rehearsals passed. They preserved the existing checkout, price, coupon, reservation, verification, and identity-token assertions and added role and permission checks, staff version changes, customer session invalidation, guest ownership and recovery, refund history and committed minor units, return quantities, exactly-once restocking with duplicate rollback, inventory ledger reconciliation, and complete synthetic audit rows.
- All 11 PostgreSQL migration files and the 11 standalone historical SQL files matched their SHA-256 checksums on the pre-migration checkpoint. PostgreSQL also matched all 11 applied checksums in its migration table. SQLite passed integrity and foreign-key checks. No operational database was used.
- The locked install and lockfile provenance checks passed on both worktrees. Both Prisma schema validations, ESLint, TypeScript, 157 automated tests and 61 PostgreSQL integration tests passed. Both npm audit scopes reported zero findings. The SQLite production build and 15 Chrome tests passed, along with the PostgreSQL production build and signed loopback smoke. Follow the [rehearsal and operational rollback instructions](../guides/DEPLOYMENT.md#prisma-7-rollback).

## Phase 7.3 Next.js and ESLint migration

Verified starting main: `b1b50a330ae270de0079f4e6d7186dc3f52a6ebf`. Phase 7.2 PR #18 is merged. The branch integrated documentation-only main commit `faaa129db47f821c82740ea1ae333d360508f976` by merge and retained the reorganized documentation paths. The migration uses the separate `feature/phase7.3-next16-eslint-migration` worktree. The original checkout retains its local `next-env.d.ts` edit and its SQLite databases. The obsolete PR #10 is closed. Sentry #15 and React Stripe #16 remain separate open proposals.

| Local check | Command and result |
| --- | --- |
| Locked installation and peers | `npm ci --ignore-scripts --no-audit --no-fund --strict-peer-deps` and `npm ls --all` passed. `npm run security:lockfile` verified 713 npm registry entries with SHA-512 integrity. |
| Native driver | `npm_config_build_from_source=true npm rebuild better-sqlite3 --foreground-scripts` passed on Node 24.24.0 arm64. A native in-memory query reported SQLite 3.53.2. |
| Generation and schema checks | `npm run prisma:generate`, `npx --no-install prisma generate --config prisma.postgresql.config.ts` and the corresponding `prisma validate --config` checks for `prisma7.config.ts` and `prisma.postgresql.config.ts` passed. Both provider probes passed. |
| Lint and route types | `npm run lint` and `npm run typecheck` passed. Typecheck generates routes before calling `tsc --noEmit --incremental false`. |
| Automated suite | `npm test` passed 159 tests. Added two synthetic Sentry tests for public versus private browser and server events. |
| Chrome | `SHOP_E2E_CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" npm run test:e2e` passed all 21 tests against the SQLite production target. Existing cases cover cart, checkout totals, returns, product editing, stock, customer directory and merchant analytics. Added cases cover Proxy responses, simultaneous customer sessions, category filters, wishlist, recovery with revocation, refund commitment and release, and manager permissions. |
| PostgreSQL | `SHOP_STOCK_POSTGRES_URL=<disposable-loopback-url> npm run test:stock:postgres` passed 61 tests on PostgreSQL 17.12. The runner applies migrations to an isolated schema and verifies existing commerce and identity records. |
| Production builds | SQLite `npm run build` and PostgreSQL `npm run staging -- start --fixture` built and started successfully. Staging applied all 11 historical migrations and `npm run staging -- smoke <session>` passed signed synthetic cancellation, lease authorization and exactly-once release. CI now also performs a PostgreSQL build against its disposable service. |
| Local launchers and SQLite | `npm run db:init` and `npm run db:check` passed on a new fixture. A second init rejected the existing database. `npm run db:upgrade` verified a backup and preserved a legacy product and integer price. `npm run dev` and `npm run demo` served a storefront and protected admin redirect. Demo had 56 products and passed SQLite integrity check. The two launchers used separate build directories and database files. |
| Prisma rollback and migrations | `node scripts/verify-prisma-rollback.cjs <pre-Prisma-7-checkout>` passed on SQLite and with `SHOP_ROLLBACK_POSTGRES_URL=<disposable-loopback-url>` on PostgreSQL. Both complete cross-version write sets and migration checksums passed. The branch changes none of the Prisma schemas, historical SQL, adapters or transaction code. |
| Audits and client artifact checks | `npm audit --audit-level=low` and `npm audit --omit=dev --audit-level=low` reported zero vulnerabilities. The SQLite browser chunks contained no server database-driver markers, secret environment names or browser source-map files in the local review. |
| Scope and privacy | `git diff --check` and redacted tracked-file/history credential review. Proxy policy and matcher remain the same. No Cache Components, Stripe SDK migration, real Stripe activity or real Sentry transport was used. |

The initial hosted PostgreSQL production build stopped because its new CI step lacked fixture Stripe configuration. The workflow now supplies synthetic Stripe values and opts that build out of Next.js telemetry. Application production secret checks remain enabled.

Review [compatibility and measured performance](DEPENDENCY_MAINTENANCE.md#phase-73-nextjs-and-eslint) and the [Prisma 7-preserving rollback](../guides/DEPLOYMENT.md#nextjs-16-framework-rollback). Known warnings include Prisma generated-module detection, Vite's future config loader, Sentry's deprecated transitive CLI, npm's future native-build configuration change and the browser runner's console color env conflict. Synthetic end-to-end runs deliberately leave identity mail delivery disabled. Real payment, refund, identity mail and telemetry provider verification remain release gates.

### Phase 7.3 final ESLint acceptance

- Verified the exact locked pre-migration configuration and compared effective rule severity and options on the storefront page, product card and server authentication module. Restored the missing compatible React checks and documented replacements and deliberate differences in the [rule comparison](DEPENDENCY_MAINTENANCE.md#eslint-10-acceptance).
- Reproduced the strict peer failure in a fresh directory for the official 16.5.1 preset with ESLint 10.16.0. The supported plugin configuration passed the strict locked install. The lockfile and dependency versions are unchanged.
- `npm run lint`, `npm run lint:verify` and `npm run typecheck` passed. The fixture check verifies seven ESLint cases and five TypeScript diagnostics. The locked install, lockfile provenance, and both Prisma schema validations passed. Full and production npm audits found zero vulnerabilities.
- `npm test` passed 159 tests, `npm run test:e2e` passed 21 Chrome tests and the disposable PostgreSQL integration run passed 61 tests. Both Next.js production builds passed. The PostgreSQL build used the same fixture-only settings as hosted CI.
- Checked tracked Markdown paths and heading links, including the documentation index, engineering notes, runbooks and all archived reports. Repaired machine-local archive links. The removed Middleware file now points to its original Git revision, and the historical environment-file reference points to the checked-in template.

## Phase 8A privileged authentication

- Started from verified main `2f883c4b1a8a8940ca385d82aeef485239411344`. The installed Vitest 5 baseline passed 159 tests.
- Local regression passed 172 automated and 22 Chrome tests. Added RFC TOTP vectors and crypto, enrollment, session, role, recovery and replay regressions. Browser coverage includes existing owner activation, temporary-password staff onboarding, system and individual revocation, invalid-code retry and protected-route denial.
- Locked npm graph passed provenance and both audit scopes. Both Prisma schema validations and production builds passed using disposable fixtures. The guarded SQLite upgrade retained a pre-migration owner and passed integrity and foreign-key checks. The operator command issued activation into a mode-0600 file and refused to overwrite it. The staging smoke verified signed synthetic cancellation and exactly-once stock release.
- See [privileged authentication](PRIVILEGED_AUTHENTICATION.md) for boundaries and the offline owner activation and recovery procedure.


### Phase 8A CTO review corrections

- Replacement challenges bind to the originating session. Initial enrollment and recovery keep their restricted flows. Individual revocation, account-wide revocation and logout cancel the applicable pending challenges.
- Logout revokes the presented token by digest even during an MFA key failure. A database error clears browser state and displays an unconfirmed-revocation warning.
- Merchant writes and CSV release revalidate identity, account version, live session and current permissions at the authorization boundary. Already-claimed checkout maintenance follows the existing service controls.
- Provider regressions cover concurrent replacement confirmation and revocation, scoped logout during key failures, revocation before inventory and refund writes, enrollment expiry, recovery regeneration, key rotation, reuse of fresh codes and the trusted operator owner reset. The browser suite also exercises cancellation and replay of the cancelled browser tokens.
- Local verification passed 183 automated tests, 23 Chrome tests and 82 PostgreSQL tests. The PostgreSQL suite passed twice after adding a narrow bounded retry for the driver's confirmed serialization abort at commit. Both production builds, schema validations, lint and type checks passed. Strict locked installation and lockfile provenance passed. Full and production npm audits reported zero vulnerabilities.
- Verified Git blob hashes for all 23 SQL files on the supplied pre-Phase 8A main. Rehearsed the additive correction from the reviewed Phase 8A SQLite schema. The owner factor and session stayed intact, the ambiguous old challenge was removed, and integrity and foreign-key checks passed.

## Phase 8B — Indian commerce review

- Implemented integer minor-unit USD and INR checkout quotes, additive historical migrations, protected India settings, GST and serviceability, a local INR demo, dispatch financial documents, and linked synthetic return credits.
- Initial baseline `2af8734e106ffc7372f00c7621889bc0afcb7a15`. Latest main includes the intervening README correction `325ad5f00e1a54f9cd10c7d8a2cc3330545cde62`.
- Verification commands and operator scope are documented in [Indian commerce](INDIAN_COMMERCE.md). Production release requires independent technical and tax review, an approved INR provider and verification of real merchant information, policies and statutory document requirements.
- Local verification ran `npm ci --ignore-scripts --strict-peer-deps --no-audit --no-fund`, the native SQLite rebuild and Prisma generation, `npm run security:lockfile` (741 SHA-512 registry entries), both `prisma validate` configs, `npm run lint`, `npm run lint:verify` (7 ESLint and 5 TypeScript diagnostics), `npm run typecheck` and `npm test` (196 passing). Full and production npm audits each reported zero findings.
- The baseline Chrome journey suite and the three India Chrome scenarios exercise both currencies, delivery rejection, saved addresses, quote breakdown, shipment-time printing, order ownership, fresh verification, independent refund approval and a partial credit note. The Indian runner makes a disposable project and builds production SQLite before it opens Chrome.
- PostgreSQL verification uses `npm run test:stock:postgres` with disposable PostgreSQL 17 and a separate generated client. The integration assertions include migrations with existing USD records, concurrent synthetic capture and numbering, immutable documents, partial credits, revoked staff authorization, and cutover denial while a USD attempt remains open.
- The fresh SQLite command passed with integrity checks and refused to overwrite an existing fixture. A separate upgrade from the Phase 8A schema created a verified backup, retained historical USD amounts, ownership metadata and the open attempt, and passed integrity. Compared all 27 historical SQL files byte-for-byte. Local documentation destinations passed. A credential pattern review found four documented PostgreSQL placeholders and no tracked database files.
- The fixture-only PostgreSQL staging launcher started with the existing safe locale settings. Storefront and admin login returned HTTP 200. No live payment providers or courier services were contacted.

### Phase 8B CTO financial integrity follow-up

- PR #28 had already merged at `4913b04562378419eba723459f4dc49812305c1e`. Owner approved a new draft. The reviewed head was `af6d669a4a7a1fe75a731267515c157cef3c4f0c`.
- Product edit submissions carry their original currency, price and timestamp. Repricing invalidates the stale submission at the mutation boundary. Archived product activation, bulk activation, creation and legacy-currency imports enforce consistent catalog rules. Coupon changes guard the original monetary state and keep zero-minimum percentages currency-independent.
- Financial summary, analytics, customer reports and CSV ledger annotations use shared capture and refund evidence. Unmatched amounts remain visible for reconciliation and do not affect verified money totals. Conflicting committed refunds block new spending.
- Separate bounds now cover stored amounts, catalog prices, checkout totals and the USD Stripe provider. The INR cutover validates every price before writing. Tests include the exact catalog, cart and provider boundaries and overflow from combined GST and shipping.
- The earlier Phase 8B local deadlock reproduction reported Prisma P2034 after exhausting bounded replay. Retained the three-execution limit and confirmed-abort classifications. Added a small jitter to retry delays to stagger retries and made cutover product locks follow stable identifier order. No external payment effects are part of the replay.
- Run `npm run test:stock:postgres -- -t 'real PostgreSQL deadlock|cutover racing'` against a disposable loopback database for the targeted contention checks. The normal PostgreSQL suite also executes both regressions and validates historical USD records after migration.
- Local verification passed 201 automated tests, 24 baseline/storefront Chrome tests including the stale-editor journey, and 3 Indian demo Chrome tests. The PostgreSQL suite reached 91 tests. Six additional isolated targeted runs each passed the real deadlock and cutover race. Both production builds, schema validations, strict locked installation, lockfile provenance (741 registry entries), lint, 7 ESLint and 5 TypeScript acceptance cases, typecheck, and zero-finding full and production npm audits passed.
- Guarded fresh SQLite initialization and the upgrade rehearsal preserved an existing USD order and open USD attempt, passed integrity, and refused to overwrite a populated fixture. Verified byte identity of all 33 integrated SQL files from merged main, including all 27 older files. Relative documentation destinations passed.

## Phase 8C — Razorpay test checkpoint

- Base main: `af663a82860b0483171ce6ff29d85c93a32f3c48`. All three jobs in [the baseline CI run](https://github.com/Rishabh-377/SHOP/actions/runs/49104139119) passed before implementation.
- Verified `npm test` with 213 passes, including 12 new Razorpay integration tests. Both inventory and refund concurrency run on PostgreSQL through `npm run test:stock:postgres`.
- Local Chrome passed 24 existing application journeys, 3 Indian demo journeys and 2 simulated Razorpay journeys. The browser fixture verifies signed confirmation against simulated provider reads, private pending status, dismissal, retry messaging and guest order access.
- Verified strict npm installation and SQLite native rebuild, SHA-512 lockfile metadata, both Prisma validations, ESLint, seven negative lint cases, five TypeScript diagnostics, and both npm audit scopes with zero findings. Existing Vite configuration and generated Prisma module warnings were non-blocking.
- Rehearsed fresh SQLite initialization and a pre-Phase 8C upgrade on disposable databases. Fresh init refused to overwrite an existing file. The upgrade verified a backup and preserved the existing USD sample order and open attempt. All 33 historical SQL files match main byte for byte. Relative documentation destinations and the credential review passed.
- Provider-hosted checkout, delivery from Razorpay and account capture settings require dedicated Razorpay test credentials. [Setup and rollback](../guides/RAZORPAY_SETUP.md) · [Payment architecture](PAYMENT_ARCHITECTURE.md)

- A December 15 SemVer advisory flagged four legacy lint-tree entries through two vulnerable SemVer references. Neither legacy plugin parent exists in the dependency graph. Removed only their four orphan lockfile records. The real SemVer 6 consumers already use 6.3.2 and SemVer 7 consumers use 7.8.6. [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6)

## Phase 8C — CTO recovery corrections

- P1-01. The prior launcher generated a new database and secrets on every start. The new runtime file and database initialization record bind the original SQLite file, staff session signing, MFA encryption and maintenance token. Resume validates the owner-only paths and original provider account and refuses a second process. Chrome stops and resumes the real server, recovers one original capture, checks inventory and provider call counts, and signs in with the original authenticator. The fixture also rejects a symlink, duplicate lock, unsafe runtime permissions and another test account.
- P2-01. The 24-hour cutoff and ignored poll errors have been replaced by durable observed state, backoff, leases and visible manual escalation. The cross-provider tests cover late capture, an old checkout with no webhook, competing workers, expired leases, and exhausted polling and webhook work.
- P2-02 and P2-03. Verified failed refunds retain their original idempotency key. Fresh MFA and matching authenticated payment and complete refund history release the reconciliation block without duplicating the operation. A corrective refund after local expiry can resolve a case without a SHOP order only after full provider repayment. Case history includes original evidence, verified resolution, actor, reason and time. Partial, ambiguous, mismatched, revoked and unauthorized attempts leave the case open. Chrome verifies a separate requester and MFA approver, provider-confirmed fixture refund and the updated ledger.
- Local verification. 219 automated cases, 109 PostgreSQL cases on each of three runs, SQLite upgrade from the reviewed head with pending provider evidence preserved, and PostgreSQL production build. Both schemas, strict installation, 737 registry entries with SHA-512 provenance, both npm audits with zero findings, ESLint, seven negative lint checks, five TypeScript diagnostics and type checking passed. Historical verification preserved all 35 reviewed SQL files, including the 33 integrated main files.
- The documented owner-provisioned Razorpay test-account rehearsal remains open. [Sandbox restart and backup](../guides/RAZORPAY_SETUP.md#resume-backup-and-recovery)

## Phase 8D white-label storefront

- [x] Verified starting main `e68bbbe7586aff479027c8130d8704c5357f00d2` and audited the reference in desktop and mobile Chrome.
- [x] Added the approved design system, motion, shared shopping UI and independent-deployment storefront settings.
- [x] Implemented private preview, asset validation, optimistic editing, fresh-MFA publishing, revision restore and portable profiles.
- [x] Ran isolated fresh SQLite initialization, verified that it refuses an existing database, and upgraded a disposable copy with backup verification. A historical USD order and open checkout attempt retained their integer amounts and state. A separate upgrade from starting main on both providers compared full rows across 11 representative tables, including merchant settings, staff MFA, USD and INR orders, GST documents, refunds, stock reservations and provider evidence. Compared all 37 historical SQL files byte-for-byte with starting main.
- [x] Local verification passed with 223 automated tests, 25 authentication and storefront Chrome tests, 4 India Chrome tests, 4 Razorpay fixture Chrome tests and 113 real PostgreSQL integration tests. The focused Chrome publication scenario also rehearsed JSON export, import and an asset that remained private until publishing. No live payments were used.
- [x] Both Prisma schema validations, both Turbopack production builds, strict locked installation, ESLint, lint acceptance (7 cases and 5 TypeScript diagnostics), TypeScript, npm registry integrity (739 packages), both npm audit scopes and repository documentation path checks passed.
- [x] SQLite backup recovery verified the published workspace and revisions in one fixture and private image bytes and their release state in another. Each restored file passed `PRAGMA integrity_check`. Original databases were outside the test scope.
- [x] Local lab comparison of production builds used four fresh Chrome contexts per viewport on 1440 × 900 desktop and 390 × 844 mobile with 4× CPU slowdown. Median homepage LCP changed from 88 ms to 162 ms desktop and 182 ms to 400 ms mobile. Desktop CLS went from 0 to 0.001; mobile stayed at 0. JavaScript transferred increased from 215,085 bytes to 265,218 bytes. Measurements were loopback-only with external requests blocked, so field INP and real network performance remain unmeasured.
- [x] Chrome verified the motion toggle reverses scoped styles, no-JavaScript catalog navigation, keyboard search focus and Escape restoration. Axe reported zero violations on five storefront routes at desktop and mobile widths.
- [ ] Independent CTO review and owner approval of the live browser evidence remain open.
- [ ] Real payment verification remains a production gate.


### Global motion and visual QA correction

- [x] Removed whole-grid sticky positioning. The showcase measures content and falls back to native scrolling on short viewports and touch devices.
- [x] Added shared overlay scroll locking, focus restoration, image enlargement and route feedback. Covered long product content, hit testing, keyboard, touch, reduced motion and script-free navigation in production-mode Chrome.
- [x] Added 48 original catalog illustrations. The eight earlier images were replaced in the final acceptance correction. See [image sources](../design/DEMO_IMAGE_SOURCES.md).
- [x] Local verification passed with 226 automated tests, 38 authentication/storefront Chrome tests, 5 India Chrome tests, 4 Razorpay fixture Chrome tests and 115 PostgreSQL integration tests. Optional visual capture is skipped in the ordinary suite and passed separately on both revisions.
- [x] Both production builds, both Prisma schema validations, locked installation, ESLint, lint acceptance, TypeScript, lockfile integrity and both npm audits passed. All 37 historical SQL files and both subsequent SQL files match the reviewed head.
- [x] The India credit-note journey now waits for an unused TOTP time step with sufficient submission time. Replay protection remains enforced. The full India suite passed.
- [x] [Visual evidence](../qa/phase8d-visual/README.md) includes desktop and mobile captures, interaction recordings and local production-build timing comparisons. Protected routes show their unauthenticated destination.
- [ ] Independent CTO review and owner visual approval remain open. The earlier image provenance gap is addressed in the final acceptance correction. Real payment verification remains a release gate.

### Independent CTO corrections

- P2-01 retains the last version acknowledged by the draft save action. Separate staff sessions must reload after a conflict.
- P2-02 shares the storefront preview presentation and preserves the private image and read-only action boundaries.
- P2-03 wraps the original marquee text whenever animation is unavailable or disabled.
- P2-04 applies independent motion controls and the same reduced-motion restrictions in storefront and preview.
- P3-01 uses the published merchant identity in product share metadata and retains trusted origins.
- P3-02 reclaims single never-published images under fresh MFA and protects every persisted reference. See the [scope reconciliation](../design/PHASE_8D_SCOPE.md).

## Phase 8D final acceptance — Issue #36

- [x] Preserve showcase geometry while cart and search overlays are open. Add browser coverage within and below the showcase.
- [x] Show actual review averages and verification status. Empty reviews have no rating or verification claim.
- [x] Replace unverified legacy catalog, hero and placeholder artwork with reproducible original illustrations. Replace prior visual evidence containing legacy artwork. See [image sources](../design/DEMO_IMAGE_SOURCES.md).
- [x] Capture populated checkout and authenticated synthetic account and order pages. See [visual evidence](../qa/phase8d-visual/README.md).
- [x] Local verification passed with 228 automated tests, 39 storefront/authentication Chrome tests, 5 India Chrome tests, 4 Razorpay fixture Chrome tests and 115 PostgreSQL integration tests. The two optional evidence tests passed separately.
- [x] Locked installation, both production builds, both schema validations, ESLint, lint acceptance, TypeScript, lockfile integrity and both npm audit scopes passed. Historical SQL and dependency files are unchanged.
- [ ] Independent CTO review and owner visual approval remain open.

## Phase 8D.1 public demo

- [x] Prepare opt-in public-demo runtime, isolated simulated checkout and branding, read-only merchant showcase and guarded synthetic PostgreSQL provisioning.
- [x] Prepare disabled-auto-deploy Render configuration and operator runbook.
- [ ] Obtain independent CTO review and owner authorization before creating resources or deploying.
- [ ] Verify hosted Render and Neon behavior after authorized provisioning.

### Local verification evidence

The isolated production-mode public demo passed its Chrome journey, including search, filtering, wishlist, cart, illustrative GST, simulated confirmation, private tracking, branding isolation, route denial and CSRF checks. Provisioning passed twice on the same disposable database. A separate unmarked nonempty database was refused and its fixture record remained intact.

The complete local regression run passed 237 automated tests, 48 Chrome tests and 115 PostgreSQL integration tests. Both schema validations, both production builds, locked installation, TypeScript, ESLint, seven negative ESLint cases, five TypeScript diagnostic checks, lockfile provenance and both npm audit scopes passed. The browser suite skipped two optional visual-evidence capture tests. The 39 historical SQL files are unchanged. See the [local screenshots and resource measurements](../evidence/phase8d1/). Hosted CI and provider-specific verification remain separate gates.

## Phase 8D.1 deployment hardening — Issue #39

- [x] Separate operator provisioning from the audited restricted runtime role. Verify effective grants and pooled connections with negative privilege tests.
- [x] Require an explicit database fingerprint and audit schemas, objects, migration history and synthetic records before provisioning. Test interrupted initialization.
- [x] Separate process liveness from on-demand readiness. Bound dynamic requests, body reads and database work. Serve bundled images without the optimizer.
- [x] Pin the PostgreSQL CI image and preserve all 39 historical SQL files.
- [x] Local verification passed 242 automated tests, 48 Chrome tests and 115 PostgreSQL integration tests. Two optional visual evidence tests were skipped. Both builds and schemas, lint, TypeScript, lockfile provenance and both npm audits passed.
- [x] The isolated public browser journey passed with a restricted role through PgBouncer transaction pooling. See [local measurements](../evidence/phase8d1-hardening/local-metrics.json) and [resource experiment](../evidence/phase8d1-hardening/simulated-limits.json).
- [ ] Independent CTO re-review and owner approval remain pending. Hosted provider privilege support, cold starts and resource limits require authorized verification. The simulated build exceeded its sampled RSS watchdog threshold. Normal production builds passed.

### Independent CTO follow-up on PR #40

- [x] Document Neon built-in large-object privilege restrictions and keep the runtime audit fail-closed.
- [x] Compare provisioning schema with PostgreSQL 17 reference signatures for each migration prefix. Reject unknown objects, schema drift, inconsistent history and incorrect synthetic records.
- [x] Assert the exact rejection for each invalid fixture after verifying its valid control. Cover marker-only initialization, a valid migration prefix, changed defaults and indexes, disabled triggers, and incorrect or missing product tax records.
- [ ] Obtain owner approval for the proposed immutable bundled catalog. Hosted deployment remains blocked pending architecture selection, independent re-review and provider verification.

## Phase 8D.2 database-free demo — Issue #39

- [x] Bundle synthetic inventory, INR settings, tax classifications, merchant examples and original art. Preserve existing UI and visitor-only simulation.
- [x] Reject database and operational integration settings. Guard Prisma and retain the separate restricted PostgreSQL verification profile.
- [x] Verify the bundled build and browser flow with no configured database and with network attempts blocked outside the Turbopack worker's loopback channel.
- [x] Keep Render Free with automatic deployment disabled. Document startup, resource limits, rollback and incident response.
- [x] Phase 8D.2 merged in PR #41 at `0e3d3b673614eb7fb147617028abd3d307389e25`; owner authorized the Render Free deployment. Post-merge CI passed all five jobs ([run](https://github.com/Rishabh-377/SHOP/actions/runs/50239077410)).
- [x] Hosted build and deployment passed on 2026-12-18. The service is available at [the public demo](https://shop-ecommerce-jis3.onrender.com), with automatic deployment disabled, `/api/health` configured, no database or operational credentials, and a dedicated authentication secret.
- [x] Hosted browser smoke checks: storefront (56 products), liveness and readiness, product page, cart, simulated INR/GST checkout and private example order tracking, read-only merchant showcase. The synthetic test order was cleared after verification. Render reported no error-level logs in the sampled post-live window; sampled peak memory was about 185 MiB against a 512 MiB limit.
- [ ] Issue #39 remains open for hosted idle cold-start timing, extended resource checks, independent browser-session isolation and a denied operational route. Local and CI isolation/route-denial evidence remains in place. Production payment and operational gates remain unchanged.

## Phase 8E — Merchant onboarding and guided setup

- [ ] Proposed scope and acceptance criteria recorded in [Issue #42](https://github.com/Rishabh-377/SHOP/issues/42). Implementation, independent review and owner merge approval remain pending.

## Public repository security audit

See the [public-exposure audit](PUBLIC_EXPOSURE_AUDIT.md) for checked GitHub settings, the redacted exposure assessment, and owner approval items. Keep production release and deployment gates in force.

## Phase 8D.3 hosted public demo acceptance

- [x] Review the original 502 window using Render events, logs and metrics. Measure one natural cold visit and a small warm sample.
- [x] Verify two hosted browser sessions, synthetic checkout, visitor isolation and denied operational routes.
- [x] Capture current hosted screenshots and review zero-cost hosting alternatives. See the [hosted acceptance evidence](../evidence/phase8d3/).
- [ ] Independent CTO review remains open before closing Issue #39.
