# Developing SHOP

SHOP is an existing full-stack store. Continue from the current application and preserve user work.

## Start here

- [Project context](docs/engineering/PROJECT_CONTEXT.md) covers product scope and what has been verified.
- [Architecture](docs/engineering/ARCHITECTURE.md) maps routes, data, payments, and configuration.
- [Roadmap](docs/product/ROADMAP.md) sets priorities. [Tasks](docs/engineering/TASKS.md) records execution status.
- [Bugs](docs/engineering/BUGS.md) lists known defects and safe checks. [Changelog](CHANGELOG.md) records delivered changes from this handoff onward.

## Development rules

- Check Git status and local changes before editing when Git metadata is available. Local `main` records the Phase 3 recovery baseline. Preserve existing work and established history.
- Keep changes focused. Follow the existing Next.js App Router layout, TypeScript, `@/` imports, Tailwind, shared Prisma client, and existing server action and route handler conventions.
- Keep interactive UI in client components. Perform authorization, validation, pricing, and writes on the server. Treat server actions and route handlers as public entry points. Proxy provides security headers. Protected pages can redirect from the server. Resource ownership and staff permissions belong at the data access or mutation boundary.
- Keep money in integer minor units. Maintain agreement between the displayed total, payment amount, and durable order snapshot. Account for retries, duplicate events, and concurrent inventory changes when editing checkout or fulfillment.
- Keep credentials, raw payment data, and personal data out of fixtures, logs, docs, and commits. Use synthetic identities and isolated SQLite copies or disposable staging resources for verification. Obtain explicit authorization before touching live services, running destructive database commands, or publishing anything externally.
- Add regression coverage when a defect escapes the existing suite. Exercise the affected feature through its normal entry point where possible. Record exact checks, outcomes, configuration assumptions, and outstanding verification.
- Update task and bug status when evidence changes. Add a changelog entry after a change is delivered and verified.

## Local checks

Use the Node 24 LTS patch pinned in `.nvmrc`, as CI does. Run `npm run security:lockfile`, `npm ci --ignore-scripts`, `npm_config_build_from_source=true npm rebuild better-sqlite3 --foreground-scripts`, and `npm run prisma:generate`. Then run `npm test`, `npm run lint`, `npm run lint:verify`, `npm run typecheck`, and `npm run build` with the environment described in [Architecture](docs/engineering/ARCHITECTURE.md). Use a temporary copy when build artifacts or test data would interfere with the user's work. Use `npm run demo` for the guarded commercial demo seed. Select the PostgreSQL config explicitly for PostgreSQL operations.

Run `npm run test:e2e` for the production-mode authentication journeys after installing Chromium with `npx playwright install chromium`. Set `SHOP_E2E_CHROME` to an installed Chrome executable when using system Chrome. The runner creates an isolated SQLite database and fixture identities, builds the app, and starts a loopback server. Admin pages must call `requireAdminPage` before querying protected data. Admin actions must verify the current database role through `getCurrentAdmin`. Keep staff provisioning operator-only.

Storefront changes must consult [Design system](docs/design/DESIGN_SYSTEM.md) and [Motion system](docs/design/MOTION_SYSTEM.md). Use the local VS/Goods design-system skill when defining component or motion rules.

## Public demo profile

Read [public demo architecture](docs/engineering/PUBLIC_DEMO_ARCHITECTURE.md) and [threat model](docs/engineering/PUBLIC_DEMO_THREAT_MODEL.md) before changing public routes. Keep the public allowlist narrow and sessions isolated. The bundled profile must stay database-free. Keep the separate loopback PostgreSQL verification role read-only. Never provision cloud resources, deploy, or run operational transactions without explicit owner authorization.
