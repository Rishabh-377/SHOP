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

GitHub reported automatic security fixes disabled, and its alert status endpoint returned 404. Ask the owner to verify the Dependency graph and enable Dependabot alerts and security updates in repository settings. The checked-in CI uses read-only contents permissions, fixture services, and no deploy jobs. The repository reported zero environments, webhooks and deployments. GitHub reports `main` unprotected, and rules inspection returned a plan-related 403. At that historical private-repository checkpoint, the recommendation was required PR review and the three then-current CI checks, conversation resolution, and protections against force pushes and deletion on an eligible plan. Until then, use owner review and check the exact PR head manually. [GitHub branch protection](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)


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

## Phase 7.3 Next.js and ESLint

The verified starting main was `b1b50a330ae270de0079f4e6d7186dc3f52a6ebf`. Next.js 16 is in active support. Next 16.5.1 requires Node ≥20.9 and accepts React and React DOM 19. ESLint 10 is supported and accepts Node 24. The published peer graph for the official ESLint preset still excludes ESLint 10 in three bundled packages. See the [strict install reproduction](#eslint-10-acceptance). SHOP uses the official `@next/eslint-plugin-next` 16.5.1 directly with ESLint 10.16.0. Dependabot groups that plugin with Next and React. [Next.js upgrade guide](https://nextjs.org/docs/app/guides/upgrading/version-16) · [Next.js support policy](https://nextjs.org/support-policy) · [Next.js ESLint configuration](https://nextjs.org/docs/app/api-reference/config/eslint) · [Next.js advisories](https://github.com/vercel/next.js/security/advisories) · [ESLint support policy](https://eslint.org/version-support/) · [ESLint 10 migration guide](https://eslint.org/docs/latest/use/migrate-to-10.0.0)

| Area | Locked versions and evidence |
| --- | --- |
| Framework and runtime | Next 16.5.1, React and React DOM 19.3.1, Node 24.24.0, npm 11. Strict peer installation, both production builds and browser checks. |
| Types | TypeScript 5.9.3, React types 19.3.3 and React DOM types 19.3.0. `next typegen` before TypeScript verifies generated App Router contracts. |
| Lint | ESLint 10.16.0, Next plugin 16.5.1, TypeScript ESLint 8.75.0, React Hooks 7.1.1, ESLint React 5.30.8, Import X 4.19.0 and JSX A11y X 0.2.1. Locked peer validation and CLI lint. |
| Test runners | Vitest 4.1.12, Vite 8.4.2, Vite React plugin 6.3.1 and Playwright 1.65.2. Verified on the existing integration suites. |
| Observability | Sentry 10.78.0 declares Next 16 support. Client/server filters covered by mock error and transaction tests. Sentry 11 remains a separate migration. |
| Database | Prisma CLI, client and both adapters 7.10.1, better-sqlite3 12.11.1 and pg 8.23.1. Native SQLite rebuilt on Apple Silicon; both schema targets generated and validated; PostgreSQL 17.12 integration and stage fixtures passed. |
| Stripe | Stripe Node 23.2.0, Stripe.js 9.14.0 and React Stripe 6.8.2. Local signed webhook and commerce fixtures. Stripe.js 10 and React Stripe 8 remain a paired future update. |

The flat configuration applies Next Core Web Vitals, Hooks correctness and exhaustive dependencies, React correctness, compatible import and accessibility checks, and TypeScript rules. The previous `no-img-element` warning remains and no unescaped-entity restriction was introduced. Lint covers application files, tests, scripts and configuration. Build output, browser reports, generated Prisma and `next-env.d.ts` are excluded. TypeScript handles JSX type, duplicate-property and undefined-name checks in the TypeScript application. The scoped PostCSS (8.5.26), Prisma Effect (3.22.1) and Sentry glob (14.0.6) overrides remain. Next 16.5.1 still declares PostCSS 8.5.23 in its package metadata. The checked-in locked tree passes production and full audits.

### ESLint 10 acceptance

Next.js documents ESLint 10 runtime support for `eslint-config-next` from 16.4. The published 16.5.1 preset declares ESLint `>=9.0.0` and includes rule compatibility adapters. In a fresh temporary directory, npm 11 rejected a strict installation of the preset alongside ESLint 10.16.0 and TypeScript 5.9.3 with `ERESOLVE`. The conflict reported by npm was `eslint-plugin-import@2.32.0` through the TypeScript resolver. Registry metadata also showed that `eslint-plugin-react@7.37.5` and `eslint-plugin-jsx-a11y@6.10.2` exclude ESLint 10. Retain the matching official Next plugin and the existing strict-compatible React, Hooks, Import X and JSX A11y X packages. No dependency versions or peer declarations changed in this correction. [Next.js upgrade guide](https://nextjs.org/docs/app/guides/upgrading/version-16) · [Next.js ESLint configuration](https://nextjs.org/docs/app/api-reference/config/eslint)

To reproduce the peer check, run the following inside a fresh temporary directory with an empty package manifest.

```sh
npm view eslint-config-next@16.5.1 dependencies peerDependencies --json
npm install --save-exact --ignore-scripts --strict-peer-deps --no-audit --no-fund eslint@10.16.0 eslint-config-next@16.5.1 typescript@5.9.3
```

The pre-migration baseline is `b1b50a330ae270de0079f4e6d7186dc3f52a6ebf`. The comparison used its locked ESLint 9.39.5, `eslint-config-next` 15.5.29 and `.eslintrc.json` extending `next/core-web-vitals`. After extracting that revision to a disposable directory and running `npm ci --ignore-scripts`, use `ESLINT_USE_FLAT_CONFIG=false ./node_modules/.bin/eslint --print-config "$file"` there. On this branch use `./node_modules/.bin/eslint --print-config "$file"`. Repeat for `src/app/page.tsx`, `src/components/ProductCard.tsx` and `src/lib/auth.ts`. Compare each rule's severity and options and normalize the previous `"warn"` and `"error"` values to 1 and 2.

All three baseline files had the same 46 active rules. The corrected config matches the severity and options of all **30 non-React rules** on all three files. This covers 21 Next rules, two Hooks rules, six accessibility rules including the Next `Image` alt-text option, and the anonymous-default-export warning now implemented by Import X. The table accounts for the 16 React rules.

| Previous React rules | Decision |
| --- | --- |
| `display-name`, `jsx-key`, `jsx-no-comment-textnodes` | Use ESLint React's maintained `no-missing-component-display-name`, `no-missing-key` and `jsx-no-comment-textnodes`, all at error severity. An explicit selector also restores the error for anonymous default JSX components. |
| `no-children-prop`, `no-danger-with-children`, `no-direct-mutation-state` | Map to `jsx-no-children-prop`, `dom-no-dangerously-set-innerhtml-with-children` and `no-direct-mutation-state`. Explicit children in factory props are still caught by `jsx-no-children-prop`. A selector covers direct `createElement` and `React.createElement` calls with a literal `dangerouslySetInnerHTML` prop plus child arguments. Unusual aliases and dynamically assembled props can differ from the older plugin. |
| `no-find-dom-node`, `no-render-return-value`, `no-is-mounted` | Use `dom-no-find-dom-node`, `dom-no-render-return-value` and an explicit error for calls to `this.isMounted()`. |
| `no-deprecated` | Use `no-component-will-mount`, `no-component-will-receive-props`, `no-component-will-update`, `dom-no-render` and `dom-no-hydrate` for relevant legacy APIs. The locked React types reject removed exports, verified with `react-dom`'s `render`. Ancient React APIs that the old plugin tracked by version have no additional lint implementation. |
| `jsx-no-duplicate-props`, `jsx-no-undef`, `no-string-refs`, `require-render-return` | The project's TypeScript check rejects duplicate JSX props (17001), undeclared JSX components (2304), a legacy string DOM ref (2322) and a void class render override (2416). These checks rely on TypeScript. All application JavaScript-family source under `src/` is currently TypeScript or TSX. |
| `jsx-uses-react`, `jsx-uses-vars` | Retired ESLint scope markers. The automatic JSX transform generates the runtime import, and TypeScript binds JSX component references. The previous config had no active unused-variable rule that depended on these markers. |

`react/no-unescaped-entities` and the other previously disabled rules remain unenforced. `npm run lint:verify` runs seven negative ESLint cases and five TypeScript diagnostics, including checks of rule severity, allowed server-side database imports, and the automatic JSX compiler setting. The fixtures are supplied in memory and run from CI alongside the full repository lint.

### Local performance comparison

One sequential run on the same Apple Silicon MacBook Air M2 with Node 24.24.0, separate SQLite databases, 56 products, 250 synthetic customers and 1,000 synthetic orders per revision. Each cold build started without Next caches. First response measures HTTP body completion. Warm numbers show median/p95 for 15 sequential requests after three warmups per route. Staff dashboard measurements used an authenticated session. RSS sums the warm launcher process tree. Peak build RSS is the maximum reported by macOS `/usr/bin/time -l` and does not measure simultaneous aggregate memory. Disk size includes the entire production `.next` tree. JavaScript covers all emitted browser chunks, including code shared across routes. Gzip totals compress each chunk separately.

| Measurement | Next 15.5.29 · Webpack | Next 16.5.1 · Turbopack |
| --- | ---: | ---: |
| Dev process ready / first storefront | 3,277 / 6,604 ms | 277 / 4,752 ms |
| Dev warm storefront p50/p95 | 66 / 223 ms | 55 / 59 ms |
| Production process ready / first storefront | 443 / 998 ms | 220 / 544 ms |
| Production warm storefront p50/p95 | 10 / 13 ms | 14 / 20 ms |
| Production warm dashboard p50/p95 | 5 / 7 ms | 9 / 14 ms |
| Cold production build | 24.77 s | 10.11 s |
| Peak build RSS | 2,251 MiB | 1,108 MiB |
| Dev / production warm process RSS | 1,580 / 423 MiB | 1,362 / 410 MiB |
| Complete build tree | 613.5 MiB | 139.8 MiB |
| Emitted JS / gzip total | 1.30 / 0.43 MiB | 0.85 / 0.28 MiB |
| Open file handles to SQLite fixture · dev / production | 1 / 2 | 1 / 1 |

The new build runs lint separately and disables Sentry source maps. Those differences and the bundler affect output size, time and memory. Warm production latency increased in this sample. These measurements are local observations from a single run and do not establish a PostgreSQL latency result, a connection-pool limit or a production service-level objective. Target-specific database behavior is covered separately by the PostgreSQL integrations and launch.
