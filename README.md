# SHOP

SHOP is an e-commerce storefront and merchant workspace built with Next.js 16 App Router, React 19, TypeScript, Tailwind CSS, Prisma, and Stripe Elements. It runs as a single application. Local development uses SQLite, and the repository includes a separate PostgreSQL schema and migrations for staging and production.

## Current features

- Server-rendered catalog and product pages with category filters, price sorting, and product metadata.
- Browser-persistent cart and wishlist, plus customer registration, sign-in, and order history.
- Stripe PaymentIntent checkout and signed webhook handling for order creation.
- Merchant dashboard, catalog updates, fulfillment controls, and customer and coupon directories. Server-side checks enforce staff identity and role.

Phases 5A–5D added private order access, authoritative checkout pricing, transactional stock reservations, and dependency security checks. **Production release remains on hold** pending Stripe test-mode evidence and operational release gates. [Roadmap](ROADMAP.md) · [Known issues](BUGS.md)

## Local setup

Use `nvm install` if needed, then select the Node 24 LTS patch pinned in `.nvmrc`. CI uses the same patch. Generate the SQLite Prisma client explicitly after installing dependencies.

```sh
nvm use
npm run security:lockfile
npm ci --ignore-scripts
npm_config_build_from_source=true npm rebuild better-sqlite3 --foreground-scripts
npm run prisma:generate
cp .env.example .env
```

Edit `.env` before starting the app. Generate `AUTH_SECRET` with `openssl rand -base64 32` and keep the value private. Catalog-only development can retain the template's Stripe placeholders while working on the storefront. Use matching Stripe **test-mode** keys and the test webhook signing secret when exercising payments.

| Variable | Local setup |
| --- | --- |
| `DATABASE_URL` | Use `file:./dev.db` for SQLite. The path resolves relative to the Prisma schema. |
| `AUTH_SECRET` | Set a locally generated signing secret. |
| `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET` | Set matching test-mode values for actual gateway tests. The publishable key is the only Stripe key intended for the browser. |
| `NEXT_PUBLIC_APP_URL` | Use `http://localhost:3000` for local development. |
| `LOG_LEVEL` | Optional. |
| `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN` | Optional monitoring configuration. Leave blank for local development. |

For fresh development, run `npm run db:init` once to create a private SQLite file at `prisma/dev.db`. The command refuses an existing path. Existing workspaces can run `npm run db:check` and use `npm run db:upgrade` if a migration is pending. Use `npm run demo` for a seeded storefront.

```sh
npm run db:upgrade
npm run db:check
npm run dev
```

The app opens at [localhost:3000](http://localhost:3000). The demo uses a separate database for its seeded records. Provision a staff identity through the [operator procedure](ARCHITECTURE.md#administrator-provisioning-and-session-cutover), then visit [admin sign-in](http://localhost:3000/admin/login).

## Verification and production-mode commands

```sh
npm test
npm run lint
npm run typecheck
npm run build
npm run start
```

Run `npx playwright install chromium` once, then `npm run test:e2e` for the browser authentication checks. The browser runner creates a temporary SQLite fixture, builds the app, and starts a loopback server.

## Project documentation

- [Development conventions](AGENTS.md) and [project context](PROJECT_CONTEXT.md)
- [Architecture and configuration](ARCHITECTURE.md) and [deployment guide](DEPLOYMENT.md)
- [Task status and verification evidence](TASKS.md) and [changelog](CHANGELOG.md)
- [Original audit](PRODUCTION_AUDIT.md) and [engineering handoff](FINAL_PROJECT_REPORT.md)

## Framework tooling

Use Node 24.24.0 and npm 11. `npm run build` and `npm run dev` select Turbopack. Lint runs independently through `npm run lint` using ESLint 10, and `npm run typecheck` generates framework route types before invoking TypeScript. Next generates `next-env.d.ts` for the current build mode. See the [tested compatibility matrix](DEPENDENCY_MAINTENANCE.md#phase-73-nextjs-and-eslint) and [framework rollback procedure](DEPLOYMENT.md#nextjs-16-framework-rollback).
