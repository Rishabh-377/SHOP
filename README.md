# SHOP

SHOP is an e-commerce storefront and merchant workspace built with Next.js 15 App Router, React 19, TypeScript, Tailwind CSS, Prisma, and Stripe Elements. It runs as a single application. Local development uses SQLite, and the repository includes a separate PostgreSQL schema and migrations for staging and production.

## Current features

- Server-rendered catalog and product pages with category filters, price sorting, and product metadata.
- Browser-persistent cart and wishlist, plus customer registration, sign-in, and order history.
- Stripe PaymentIntent checkout and signed webhook handling for order creation.
- Merchant dashboard, catalog updates, fulfillment controls, and customer and coupon directories. Server-side checks enforce staff identity and role.

Phase 4 is complete. The framework and administrator authentication have been hardened, and local tests cover administrator and customer journeys. **Production release remains on hold** while order ownership, coupon pricing, inventory concurrency, and deployment verification are open. [Roadmap](ROADMAP.md) · [Known issues](BUGS.md)

## Local setup

Use Node.js 20 as in CI. Node.js 24 was also verified during Phase 4.

```sh
npm ci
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

Initialize the local schema and start the development server.

```sh
test -e prisma/dev.db || touch prisma/dev.db
npx prisma db push --schema prisma/schema.prisma
npm run dev
```

The app opens at [localhost:3000](http://localhost:3000). The database starts empty. The optional demo seed uses `tsx`, which the lockfile does not currently provide. See the [seed issue](BUGS.md#shop-001--fresh-setup-cannot-run-the-seed-command). Provision a staff identity through the [operator procedure](ARCHITECTURE.md#administrator-provisioning-and-session-cutover), then visit [admin sign-in](http://localhost:3000/admin/login).

## Verification and production-mode commands

```sh
npm test
npm run lint
npx --no-install tsc --noEmit --incremental false
npm run build
npm run start
```

Run `npx playwright install chromium` once, then `npm run test:e2e` for the browser authentication checks. The browser runner creates a temporary SQLite fixture, builds the app, and starts a loopback server.

## Project documentation

- [Development conventions](AGENTS.md) and [project context](PROJECT_CONTEXT.md)
- [Architecture and configuration](ARCHITECTURE.md) and [deployment guide](DEPLOYMENT.md)
- [Task status and verification evidence](TASKS.md) and [changelog](CHANGELOG.md)
- [Original audit](PRODUCTION_AUDIT.md) and [engineering handoff](FINAL_PROJECT_REPORT.md)
