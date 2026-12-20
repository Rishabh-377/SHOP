<div align="center">

# SHOP

**A full-stack commerce platform for independent retailers.**

Storefront · Customer accounts · Merchant operations · Inventory · Payments · White-label storefront

![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-7-2D3748?logo=prisma)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-24_LTS-339933?logo=nodedotjs&logoColor=white)

**[Explore the live demo](https://shop-ecommerce-jis3.onrender.com)** · [Merchant showcase](https://shop-ecommerce-jis3.onrender.com/demo/merchant)

[Preview](#live-demo) · [Quick start](#quick-start) · [Capabilities](#capabilities) · [Architecture](#architecture) · [Documentation](#documentation)

</div>

> **Public demo is live.** The database-free Phase 8D.2 storefront runs on Render Free. It uses synthetic data and simulated checkout; real payments and production commerce remain gated.

## Live demo

**[shop-ecommerce-jis3.onrender.com](https://shop-ecommerce-jis3.onrender.com)**

Try the 56-product catalog, search, filters, wishlist, cart, simulated INR checkout with illustrative GST, browser-specific order tracking, and temporary [branding](https://shop-ecommerce-jis3.onrender.com/demo/brand). The [merchant showcase](https://shop-ecommerce-jis3.onrender.com/demo/merchant) is read-only and contains fictional reporting. No sign-in or real payment is required. Because the service runs on Render Free, the first request after inactivity may take about a minute.

### Desktop storefront

[![SHOP desktop storefront](docs/evidence/phase8d2/desktop-storefront.png)](https://shop-ecommerce-jis3.onrender.com)

### Mobile storefront and simulated checkout

| Mobile storefront | Simulated checkout |
| --- | --- |
| <img src="docs/evidence/phase8d2/mobile-storefront.png" alt="SHOP responsive mobile storefront" width="270"> | <img src="docs/evidence/phase8d2/simulated-checkout.png" alt="Simulated INR checkout with GST breakdown" width="640"> |

### Merchant showcase

[![Read-only SHOP merchant dashboard](docs/evidence/phase8d2/merchant-showcase.png)](https://shop-ecommerce-jis3.onrender.com/demo/merchant)

*These are real browser captures from the reviewed Phase 8D.2 production build, not mockups. The same release was deployed and smoke-tested on Render on 18 December 2026. See the [deployment guide](docs/guides/PUBLIC_DEMO_DEPLOYMENT.md) for the remaining acceptance gates.*

## Overview

SHOP combines a customer-facing storefront and a role-protected merchant workspace in one application. It is designed for independently deployed, customizable stores, with SQLite for local development and PostgreSQL for staging and production-oriented workflows.

## Capabilities

| Storefront | Merchant workspace |
| --- | --- |
| Catalog, search, filters and product pages | Product, category and coupon management |
| Cart, wishlist and customer accounts | Inventory reservations and movement history |
| Editorial storefront, motion preference and merchant policies | Brand studio, private preview and MFA-protected publishing |
| Saved addresses and private order history | Fulfillment, manual tracking and returns |
| Email verification and account recovery | Refund review and independent approval |
| Stripe PaymentIntent checkout | Staff MFA, permission controls, customer directory and analytics |

Financial and identity controls include server-authoritative prices, signed webhook verification, bounded inventory and coupon reservations, scoped guest recovery, session revocation and audited merchant operations.

## Quick start

**Requirements:** Node.js 24 LTS (see `.nvmrc`), npm 11 and native build tooling for SQLite. Use a local checkout of the public SHOP repository.

```sh
nvm install
nvm use
npm run security:lockfile
npm ci --ignore-scripts
npm_config_build_from_source=true npm rebuild better-sqlite3 --foreground-scripts
npm run prisma:generate
```

### Commercial demo

```sh
npm run demo
```

Open [storefront](http://127.0.0.1:3100/) or [merchant workspace](http://127.0.0.1:3100/admin). The isolated demo uses synthetic records, with no real payment movement. Follow the [demo guide](docs/guides/DEMO_GUIDE.md) for local sign-in and presentation instructions.

### Development

For a fresh checkout only, copy the environment template if it does not already exist. Configure a private signing secret and local SQLite URL; see [architecture and configuration](docs/engineering/ARCHITECTURE.md). Keep credentials outside Git.

```sh
test -f .env || cp .env.example .env
# Edit .env privately before continuing.
npm run db:init   # Fresh database only; refuses an existing file.
npm run db:check
npm run dev
```

Open [localhost:3000](http://localhost:3000). For existing databases, skip initialization and consult the [database upgrade and backup instructions](docs/guides/DEMO_GUIDE.md#development-database-and-branding). Never reset a database to resolve a startup error.

## Architecture

```text
src/          Application routes, components and domain logic
prisma/       SQLite and PostgreSQL schemas, historical migrations
scripts/      Local launchers, fixtures, verification and recovery
tests/        Browser regression suites
public/       Storefront assets
.github/      CI and dependency automation
docs/         Engineering, operations, product and historical records
```

Next.js 16 App Router and React render the storefront and merchant workspace. Server-side authorization, validation and transaction boundaries protect Prisma-backed data. PostgreSQL staging uses a separately selected client and schema. Stripe checkout and reconciliation remain subject to approved sandbox verification. The [merchant setup guide](docs/guides/MERCHANT_SETUP.md) covers storefront customization, and the [white-label architecture](docs/engineering/WHITE_LABEL_ARCHITECTURE.md) covers storage and publication.

## Verification

Phase 8D.2 verification includes **247 automated tests, 48 Chrome tests and 115 PostgreSQL integration tests**. Both production builds, both Prisma schemas, lockfile provenance, TypeScript, ESLint and both npm audit scopes passed; two optional visual-evidence tests were skipped in the regular suite. The [post-merge CI run](https://github.com/Rishabh-377/SHOP/actions/runs/50239077410) passed all five jobs. The hosted storefront, readiness, cart, simulated checkout, tracking and merchant showcase were smoke-tested separately. Extended resource testing, idle cold-start and hosted session-isolation verification remain open. SHOP uses Next.js 16.5.1 with Turbopack and ESLint 10.16.0. Type checks generate framework route types before running TypeScript. See the [verification ledger](docs/engineering/TASKS.md#phase-8d2-database-free-demo--issue-39).

```sh
npm test
npm run lint
npm run lint:verify
npm run typecheck
npm run build
npx --no-install playwright install chromium
npm run test:e2e
npm run test:stock:postgres
npm run security:lockfile
npm audit --audit-level=low
npm audit --omit=dev --audit-level=low
```

Use isolated fixtures and follow the [engineering conventions](AGENTS.md) and [staging guide](docs/guides/STAGING_PAYMENTS.md) before running database-backed checks.

## Documentation

| Area | Start here |
| --- | --- |
| Engineering | [Architecture](docs/engineering/ARCHITECTURE.md) · [Verification ledger](docs/engineering/TASKS.md) · [Known issues](docs/engineering/BUGS.md) · [Dependency maintenance](docs/engineering/DEPENDENCY_MAINTENANCE.md) |
| Operations | [Commercial demo](docs/guides/DEMO_GUIDE.md) · [Staging payments](docs/guides/STAGING_PAYMENTS.md) · [Deployment and rollback](docs/guides/DEPLOYMENT.md) |
| Product | [Roadmap](docs/product/ROADMAP.md) · [Project context](docs/engineering/PROJECT_CONTEXT.md) |
| History | [Changelog](CHANGELOG.md) · [Historical reports](docs/archive/README.md) |

[Complete documentation index](docs/README.md)

## Security and release policy

Never commit secrets or customer records. Use synthetic data and approved sandbox credentials. Preserve historical migrations, ownership checks and financial integrity. Deployment and live payments require explicit owner approval and completion of the outstanding release gates.

### Indian commerce preview

Run `npm run demo:india` on Node 24 with the usual locked install and native SQLite build. Open `http://127.0.0.1:3101`. The launcher creates a separate INR demo database and protected synthetic credentials. The existing USD demo remains available. See the [Indian commerce runbook](docs/engineering/INDIAN_COMMERCE.md) for configuration and scope.

---

Public repository · SHOP development project

Use the [security policy](SECURITY.md) for responsible disclosure. The repository has no declared project license.

//Thank You

## Razorpay sandbox

See the [setup guide](docs/guides/RAZORPAY_SETUP.md) for the localhost launcher and the [payment architecture](docs/engineering/PAYMENT_ARCHITECTURE.md) for checkout and reporting.

## Public interactive demo

Phase 8D.2 replaces the earlier public PostgreSQL deployment proposal with an immutable bundled synthetic catalog. The [live public demo](https://shop-ecommerce-jis3.onrender.com) runs without database or operational credentials, with automatic deploys disabled. Production commerce retains its separate PostgreSQL architecture and payment release gates. See the [deployment guide](docs/guides/PUBLIC_DEMO_DEPLOYMENT.md), [architecture](docs/engineering/PUBLIC_DEMO_ARCHITECTURE.md) and [threat model](docs/engineering/PUBLIC_DEMO_THREAT_MODEL.md).
