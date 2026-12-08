# SHOP architecture

SHOP deploys as one Next.js **15.1.7** App Router application with React **19.0.0**, TypeScript, Tailwind CSS, and Lucide icons. Server components query Prisma **6.19.3** directly. Client components handle interactions, Zustand browser persistence, and Stripe Elements. Shared libraries cover authentication, validation, pricing helpers, logging, and monitoring.

| Location | Responsibility |
| --- | --- |
| `src/app` | Storefront, product details, checkout, wishlist, public tracking, accounts, and admin pages. |
| `src/app/actions/customer.ts`, `src/app/admin/actions.ts` | Form submissions, customer identity and addresses, catalog changes, fulfillment, and audit events. |
| `src/components`, `src/store`, `src/types` | Reusable UI, cart and wishlist state, and shared types. |
| `src/lib`, `src/middleware.ts` | Prisma, Stripe, Zod, bcrypt, signed JWT cookies, logging, rate limiting, SEO, and admin routing. |
| `prisma`, `scripts`, `.github/workflows` | Schemas and migrations, database operation scripts, and CI checks. |

## HTTP endpoints

| Method and route | Current role |
| --- | --- |
| `GET /api/products` | Lists active catalog items. The search query is currently ignored. |
| `GET /api/products/[id]` | Resolves an active product by ID or slug. |
| `POST /api/cart/verify` | Validates requested items and calculates current totals and stock from the database. |
| `POST /api/coupons/verify` | Checks eligibility and calculates the cart preview discount. |
| `POST /api/checkout` | Reprices active items, checks stock, and creates a USD Stripe PaymentIntent. |
| `POST /api/webhooks/stripe` | Verifies the Stripe signature. A successful event persists an order and line items and decrements stock within a transaction. |

The browser confirms payment through Stripe Elements and returns to `/checkout/success`. The return page currently uses redirect parameters and clears the cart on mount. The webhook creates the order independently of that page. See [bugs](BUGS.md) for the gaps in this contract.

## Data and identity

- Prisma models cover users, addresses, categories, products, coupons, orders, order items, reviews, wishlist items, and audit logs. Unique order numbers and Stripe references identify orders. Cart and wishlist browser state uses local storage.
- `prisma/schema.prisma` defaults to SQLite. `prisma/schema.postgresql.prisma` and the initial PostgreSQL migration target production. The deployment script selects the PostgreSQL schema, while package client generation and CI migration status use the default schema. No PostgreSQL deployment was verified.
- The local SQLite database passed integrity and foreign-key checks. The audit counted 7 products, 2 users, 12 reviews, 3 coupons, and 0 orders.
- Identity uses bcrypt password hashes and separate HTTP-only signed cookies for customers and admins. Admin middleware checks the signed role. Order visibility and admin session issuance have open authorization defects.

## Configuration and operations

| Variables | Role |
| --- | --- |
| `DATABASE_URL`, `AUTH_SECRET`, `ADMIN_SECRET` | Database connection, JWT signing, configured admin fallback passphrase. |
| `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET` | Matching Stripe environment, client integration, and signature verification. |
| `NEXT_PUBLIC_APP_URL`, `NODE_ENV`, `VERCEL_ENV`, `LOG_LEVEL` | Site URLs, runtime environment, strict validation switch, and log level. |
| `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN` | Optional server and browser monitoring configuration. |
| `BACKUP_DIR`, `BACKUP_RETAIN_DAYS` | Optional backup script destination and retention. |

Use names from [.env.example](.env.example) and configuration from the target environment. A configured local build needs explicit auth and Stripe values. Test fixtures suffice for compilation. An actual gateway test needs valid test-mode credentials and a reachable webhook. PostgreSQL tooling is required for backup and restore. See [deployment guidance](DEPLOYMENT.md) and [operations notes](PRODUCTION_INFRASTRUCTURE.md) for historical deployment plans.
