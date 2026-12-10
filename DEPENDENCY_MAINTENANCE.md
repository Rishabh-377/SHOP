# SHOP dependency maintenance

The initial dependency assessment below was reviewed 2026-12-09 against main at `75e513813532d78a8eb024208f1e08cd78b392b7`. Keep the production and full low-threshold npm audits, the SHA-512 lockfile provenance check and explicit Prisma generation after the locked install. Audit findings describe known advisories for npm packages. Runtime security and end-of-support status require separate vendor checks.

## Phase 7.1 historical update decisions

| Component | Locked versions and disposition |
| --- | --- |
| Node.js | **Security update.** Pin Node 24 LTS to 24.24.0 and raise the minimum 24.x version in the manifest and root lock metadata. The December security release fixes high-severity issues in the 24.x line. The published SHA-256 was checked before local verification. [Node security release](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases) |
| Prisma | CLI and client stay aligned on 6.19.3 for this checkpoint. No matching npm advisory was returned. Upstream ended v6 security support on 2026-11-19, so this is a temporary risk. Review a supported v7 migration promptly. The v8 CLI release candidate advertised by npm is unsuitable for this maintenance update. [Prisma release status](https://www.prisma.io/docs/orm/release-status) |
| Next.js and React | Next.js and its ESLint config stay on 15.5.29, with React and React DOM paired at 19.2.9. The Next.js version includes maintenance security backports. Review any subsequent 15.x security release promptly. Maintenance for 15.x ends 2027-01-31. Review Next 16 and the React 19.3 pair together with App Router, Server Action and rendering tests. [Next.js 15.5.29](https://github.com/vercel/next.js/releases/tag/v15.5.29) · [React advisory](https://github.com/advisories/GHSA-xqc2-xf4c-x3h3) · [Next.js support policy](https://nextjs.org/support-policy) |
| Stripe | Keep the server SDK at 22.5.0, React bindings at 6.8.2 and Stripe.js at 9.14.0. Same-major updates are maintenance candidates. Review the pinned Stripe API behavior, client/server pairing, and signed checkout and refund fixtures before adopting them. Review SDK major upgrades separately. |
| Observability | Sentry remains on 10.78.0. Its transitive `@sentry/cli` 2.58.6 is deprecated, and the Next.js SDK warns about the client configuration filename. Review these with the Sentry major upgrade and verify approved staging event delivery. |
| Authentication and validation | Keep `jose` 6.2.10, `bcryptjs` 3.0.3 and `zod` 4.6.6. Evaluate compatible releases in focused PRs covering cookie signatures and revocation, password hashing and checkout input validation. The npm audit did not identify an immediate update for these pins. |
| Test and lint tooling | Keep Vitest 4.1.12, Vite 8.4.2, Vite React plugin 6.1.0, Playwright 1.62.1 and TypeScript 5.9.3. Coordinate Playwright updates with its installed browser and preserve PostgreSQL concurrency coverage. Vite warns about its future native config loader. ESLint 9.39.5 is functional and out of upstream support. Move to ESLint CLI and flat config with a verified supported toolchain. [ESLint version support](https://eslint.org/version-support/) · [Next.js 16 upgrade guide](https://nextjs.org/docs/app/guides/upgrading/version-16) |

`npm outdated` identified same-major maintenance candidates in Stripe, jose, Playwright and tooling. Both audits were clean, and the Node patch was the compatible security update justified in this checkpoint. The resolved npm package graph and dependency overrides stayed identical.

Review the scoped overrides on 2027-01-15 or earlier if an advisory lands. Next's nested PostCSS is pinned to 8.5.26 and SHOP's direct PostCSS resolves to 8.5.34. Prisma config uses patched `deepmerge-ts` 8.0.0 and `effect` 3.22.1. Sentry's bundler uses `glob` 14.0.6. Remove an override only after the upstream graph clears both audits and the affected build or Prisma workflow passes. [Runtime and dependency trust](ARCHITECTURE.md#runtime-and-dependency-trust)

## Phase 7.1 historical Prisma 7 migration assessment

Use a dedicated, manually reviewed PR. Pin the same tested stable v7 version of Prisma CLI, client, and both adapters. The current Node and TypeScript satisfy the guide's floors of Node 20.19 and TypeScript 5.4. Verify the generated modules, TypeScript, Next server bundling, and CommonJS operator scripts together before changing the package module mode. [Prisma 7 upgrade guide](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7)

1. **Configuration.** Move the package seed config and CLI datasource URLs into explicit Prisma configuration. Keep the SQLite and PostgreSQL schemas, config selection and migration paths deliberate. Load env files explicitly for local CLI usage and keep CI and staging fixture variables isolated. Check that a missing database URL, schema validation, and generation behave as intended without reaching an external database.
2. **Client generation.** Migrate both schemas from `prisma-client-js` to the explicit-output `prisma-client` generator. Plan provider-specific generation outputs, module formats and imports. Update the app singleton, Prisma imports, generated SQL helpers, CommonJS scripts and the PostgreSQL test runner's temporary client before removing any compatibility paths.
3. **Database adapters.** Use `@prisma/adapter-better-sqlite3` for file-backed SQLite and `@prisma/adapter-pg` with `pg` for PostgreSQL. Verify SQLite relative paths, dates, foreign keys, lock behavior and native binary support on Apple Silicon and hosted Linux. Use a narrowly reviewed native build or verified binary path if needed by the SQLite driver, while keeping general lifecycle scripts disabled. Verify PostgreSQL TLS certificate trust and UTC timestamps. [Driver adapter guidance](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7)
4. **Transactions and connections.** Compare Prisma 6 pool limits, connection/acquisition and idle timeouts with the pg driver defaults. Reuse one application client per process and close disposable clients. Test serializable isolation and the adapter's error mappings for deadlocks, serialization and unique constraints before changing retry logic. Verify affected paths using independent connections. [Prisma connection pool](https://www.prisma.io/docs/orm/v7/prisma-client/setup-and-configuration/databases-connections/connection-pool)
5. **Migration and seed entry points.** Update operator, staging, demo and test commands. The current runners use `db push --skip-generate` and PostgreSQL tests use `db execute --schema`, flags removed by v7. Select the correct config for `db execute` and make generation and seeding explicit steps. Reconcile the existing legacy seed command, which references absent `tsx`, separately from the working commercial demo seed. Preserve migration history and rehearse against protected copies and fresh disposable databases.
6. **Regression gates.** Run clean installs, both generated clients, schema validation, migrations on both empty and populated fixtures, and both production builds. Keep all automated, Chrome and real PostgreSQL suites. Exercise price and coupon snapshot consistency, racing holds, duplicate signed webhooks, exactly-once inventory capture or release, refunds with independent approval, returns, and raw reporting queries. Verify normalized identities, single-use verification and recovery, session revocation, role checks, and last-owner concurrency. Check persisted amounts, stock, foreign keys, date handling and audit history before considering data migration in a release environment.

Monitor advisories while Prisma 6 remains in use. Treat the unsupported ORM as a release risk even while the current lockfile audits cleanly. Reassess higher urgency if an applicable advisory appears. [Prisma support policy](https://www.prisma.io/docs/versioning-and-support)

## Repository operations

The npm and Actions version-update jobs use the default branch, currently `main`. Weekly npm and monthly Actions runs retain their groups and PR limits. The database group keeps Prisma minor and patch version updates together. The two semver-major ignore rules apply to routine version updates. Dependabot's security-only path ignores update-type filters when explicit version ranges are absent. [Dependabot options](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference) · [Dependabot filtering implementation](https://github.com/dependabot/dependabot-core/blob/main/common/lib/dependabot/config/ignore_condition.rb)

GitHub reports no open Dependabot PRs. The closed Prisma PRs #7 and #8 each upgraded one package and targeted the obsolete Phase 5D branch. Older merged PRs #3–#6 targeted that branch and should not be treated as maintenance PRs pending against main. [CLI PR #7](https://github.com/Rishabh-377/SHOP/pull/7) · [Client PR #8](https://github.com/Rishabh-377/SHOP/pull/8)

GitHub reported automatic security fixes disabled, and its alert status endpoint returned 404. Ask the owner to verify the Dependency graph and enable Dependabot alerts and security updates in repository settings. The checked-in CI uses read-only contents permissions, fixture services, and no deploy jobs. The repository reported zero environments, webhooks and deployments. GitHub reports `main` unprotected, and rules inspection returned a plan-related 403. For the private repository, prefer required PR review and these three CI checks, conversation resolution, and protections against force pushes and deletion on an eligible plan. Until then, use owner review and check the exact PR head manually. [GitHub branch protection](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)


## Prisma 7 checkpoint

Phase 7.2 adopted stable Prisma 7.10.1 for CLI, client and both driver adapters. The vendor's transitive engine build identifier has its own versioning. The CLI and client are stable v7. The existing `effect` override remains necessary. Removing it reproduced high-severity npm audit findings through `@prisma/config`; restoring 3.22.1 cleared them. The obsolete `deepmerge-ts` override was removed. The PostCSS and Sentry scope-specific overrides remain in place. See the [runtime and operations notes](ARCHITECTURE.md#prisma-7-runtime).

### Prisma 6 vs 7 fixture comparison

Measured on the same Apple Silicon Mac with Node 24.24.0, equivalent SQLite demo fixture copies and production Next builds. Timings exclude Stripe and remote infrastructure. The app was started once per version and sampled after 12 warm storefront requests. The driver probe used three fresh processes per version. The query figures are representative local workloads and use the median of three runs per version. Inventory figures measure four requests to one SQLite client and exclude cross-process contention.

| Measurement | Prisma 6.19.3 | Prisma 7.10.1 |
| --- | ---: | ---: |
| Next startup to first storefront response | 1,412 ms | 1,477 ms |
| Warm Next process RSS | 277 MiB | 409 MiB |
| Driver load and connection, median | 21 ms | 118 ms |
| First successful driver query from process start, median | 24 ms | 145 ms |
| Product checkout-style serializable read and write, p50/p95 | 0.85 / 1.35 ms | 0.74 / 0.97 ms |
| Merchant aggregate SQL, p50/p95 | 0.05 / 0.09 ms | 0.04 / 0.05 ms |
| Batch of four same-process inventory transactions, p50/p95 | 11.29 / 24.11 ms | 2.58 / 3.55 ms |
| Build server output | 29,347,176 B | 30,928,068 B |
| Build public static output | 1,374,943 B | 1,374,937 B |

The fixture showed higher warm RSS and slower initial driver connection. Local warmed transaction numbers do not establish a change in hosted or PostgreSQL throughput. The PostgreSQL fixture suites verified concurrent locks and transaction retry correctness. Measure connection saturation and process memory in the deployment topology before release.


### Generated-module warning

Node 24 can emit `MODULE_TYPELESS_PACKAGE_JSON` from generated Prisma TypeScript loaded by CommonJS operator scripts. Both apps build and the scripts complete on the pinned runtime. Track any vendor generator change and test generated module extensions and loading in a focused tooling change. Keep CommonJS and the repository module mode while verifying this database migration.
