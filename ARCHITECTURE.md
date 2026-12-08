# SHOP architecture

SHOP deploys as one Next.js **15.5.29** App Router application with React **19.2.9**, TypeScript, Tailwind CSS, and Lucide icons. Server components query Prisma **6.19.3** directly. Client components handle interactions, Zustand browser persistence, and Stripe Elements. Shared libraries cover authentication, validation, pricing helpers, logging, and monitoring.

| Location | Responsibility |
| --- | --- |
| `src/app` | Storefront, product details, checkout, wishlist, public tracking, accounts, and admin pages. |
| `src/app/actions/customer.ts`, `src/app/admin/actions.ts` | Form submissions, customer identity and addresses, catalog changes, fulfillment, and audit events. |
| `src/components`, `src/store`, `src/types` | Reusable UI, cart and wishlist state, and shared types. |
| `src/lib`, `src/middleware.ts` | Prisma, Stripe, Zod, bcrypt, signed JWT cookies, logging, rate limiting, SEO, and security headers. |
| `prisma`, `scripts`, `.github/workflows` | Schemas and migrations, database operation scripts, and CI checks. |

## HTTP endpoints

| Method and route | Current role |
| --- | --- |
| `GET /api/products` | Lists active catalog items. The search query is currently ignored. |
| `GET /api/products/[id]` | Resolves an active product by ID or slug. |
| `POST /api/cart/verify` | Validates requested items and calculates current totals and stock from the database. |
| `POST /api/coupons/verify` | Checks eligibility and calculates the cart preview discount. |
| `POST /api/checkout` | Reprices the reviewed cart, reserves an eligible coupon, saves the checkout snapshot, and associates a USD Stripe PaymentIntent. |
| `POST /api/webhooks/stripe` | Verifies the Stripe signature. A successful event persists an order and line items and decrements stock within a transaction. |

The browser confirms payment through Stripe Elements and returns to `/checkout/success`. The return page requests private, webhook-verified status and clears the matching cart only after order creation.

## Data and identity

- Prisma models cover users, addresses, categories, products, coupons, orders, order items, reviews, wishlist items, and audit logs. Unique order numbers and Stripe references identify orders. Cart and wishlist browser state uses local storage.
- `prisma/schema.prisma` defaults to SQLite. `prisma/schema.postgresql.prisma` and the initial PostgreSQL migration target production. The deployment script selects the PostgreSQL schema, while package client generation and CI migration status use the default schema. No PostgreSQL deployment was verified.
- The local SQLite database passed integrity and foreign-key checks. The audit counted 7 products, 2 users, 12 reviews, 3 coupons, and 0 orders.
- Identity uses bcrypt password hashes and separate HTTP-only signed cookies for customers and admins. Middleware sets response security headers. Every protected admin page and mutation verifies the admin token and checks the current database role and identity. Protected pages issue a relative server-side login redirect when authorization fails. Order visibility still has open ownership defects.

## Configuration and operations

| Variables | Role |
| --- | --- |
| `DATABASE_URL`, `AUTH_SECRET` | Database connection and JWT signing. |
| `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET` | Matching Stripe environment, client integration, and signature verification. |
| `NEXT_PUBLIC_APP_URL`, `NODE_ENV`, `VERCEL_ENV`, `LOG_LEVEL` | Site URLs, runtime environment, strict validation switch, and log level. |
| `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN` | Optional server and browser monitoring configuration. |
| `BACKUP_DIR`, `BACKUP_RETAIN_DAYS` | Optional backup script destination and retention. |

Use names from [.env.example](.env.example) and configuration from the target environment. A configured local build needs explicit auth and Stripe values. Test fixtures suffice for compilation. An actual gateway test needs valid test-mode credentials and a reachable webhook. PostgreSQL tooling is required for backup and restore. See [deployment guidance](DEPLOYMENT.md) and [operations notes](PRODUCTION_INFRASTRUCTURE.md) for historical deployment plans.

## Administrator provisioning and session cutover

Run the provisioner from a trusted operator environment with the generated Prisma client for the target provider. Supply the authorized database connection and a password-manager-generated password through standard input. The command takes only the administrator email as an argument. This example uses a placeholder for the operator's secret manager command.

```sh
your-secret-manager-command | node scripts/provision-admin.cjs admin@example.com
```

The script normalizes email and requires a unique password of at least 16 characters and at most 72 UTF-8 bytes. It creates a new administrator with a bcrypt hash and refuses an existing identity. Use a reviewed database account-management operation for credential resets or role changes. Never run the demo seed as a production provisioning step. Inventory existing staff rows and replace, reset, or revoke previously seeded administrators before enabling access.

The admin cookie is `shop_admin_session_v2`. Its JWT uses HS256, an explicit issuer and admin audience, the user ID as subject, and required time, identity, and role claims. It expires after eight hours. Production cookies use Secure, HTTP-only, and SameSite=Lax. Old admin tokens and customer tokens cannot authorize admin requests. Logout clears both admin cookie names and preserves the customer session. Protected pages and mutations re-read the user row, so deletion, role revocation, and email changes deny further access.

Switch all runtime instances to the patched build together. Remove the unused `ADMIN_SECRET` setting. Require admins to sign in again using provisioned credentials. Use a strong managed `AUTH_SECRET` shared by the patched instances. Rotate it if previously exposed or as part of a controlled cutover. Rotation also invalidates active customer sessions. Serve production over HTTPS.

## Customer sessions and private order tracking

The customer cookie remains separate from the administrator cookie. Customer JWTs require a current database identity, role, and version. The version is the user's existing `updatedAt` timestamp. Customer logout advances it with a conditional write, invalidating the customer's existing sessions across devices. Pre-Phase 5A customer tokens lack this version and require sign-in again.

Account summaries and order history use the authenticated user ID. Checkout records the server-verified customer ID in Stripe intent metadata. The signed webhook associates that ID with the paid order if the customer still exists. Receipt email is contact data. Existing orders without an owner are kept out of account views until ownership is independently verified. No email-based backfill runs.

Guests use their original checkout browser. Checkout issues a seven-day HTTP-only signed cookie scoped to one payment reference and one tracking path. Only an unowned order with that exact reference is eligible. The tracking query selects purchased items and fulfillment details without name, email, or shipping address. Unauthorized and missing references receive the same 404. Account, tracking, and admin responses use private, no-store caching. Older guest orders and expired or lost browser cookies have no automated recovery path. Staff can review them through existing administrator controls.

Fulfillment is staff-only. A paid order advances through processing, shipping, and delivery. An unshipped order can be cancelled after payment is failed or refunded. This phase adds no cancellation endpoint for shoppers and performs no refunds.

## Authoritative checkout and reconciliation

Cart, coupon preview, and payment setup share one pricing service. The service bounds cart size, consolidates quantities before stock checks, loads active product prices, and calculates USD amounts in integer cents. The existing rules provide free standard US shipping and no configured tax calculation. Variants, coupon stacking, customer-specific discounts, coupon start dates, and product/category promotion scopes have no data model. Checkout supports one global coupon with availability, expiry, minimum subtotal, and usage limits. Fixed discounts are capped at the subtotal. Payments below $0.50 are rejected. Percentage discounts round half up once, on the subtotal.

The browser reviews a server quote fingerprint before starting payment. The server reprices new attempts and returns a revised quote for another review when the financial snapshot changes. A transaction stores line IDs, quantities, prices, discount, shipping, tax, currency, and total together with the current customer ID, or a guest association. The browser attempt UUID is a resume credential. Only its server-derived ID reaches Stripe metadata, and it is also the Stripe idempotency key input. A linked retry retrieves the existing PaymentIntent. An unlinked attempt older than 23 hours requires staff review.

A coupon slot is reserved atomically with the snapshot. Verified fulfillment retains that slot as used. Failed payment attempts retain the reservation for retry. Verified Stripe cancellation releases it once. Coupon expiry prevents new reservations and leaves previously quoted attempts intact. Staff must review abandoned or ambiguous intents in Stripe and confirm cancellation before releasing capacity. No automated expiry sweep exists.

Signed success events must match the stored intent, internal reference, amount received, intended amount, currency, and succeeded status. The database transaction claims the attempt, conditionally decrements stock, and creates one paid order from snapshot prices. Failed or canceled events cannot regress a completed order. Mismatches, unknown captured payments, missing fulfillment details, and captured payments with insufficient stock create a durable reconciliation record visible to staff. Recovery, refunds, and stock reservations require separate workflows. The customer status endpoint exposes only payment state and preserves the Phase 5A customer and guest authorization boundaries.

## Phase 5C stock reservations

`products.inventory_count` is sellable availability. `reserved_count` is the quantity held by active or cancellation-pending reservations. Their sum is unconsumed stock on hand. Captured units leave that sum when the paid order is created. Staff enter an on-hand quantity. The write compares both previous counters and cannot lower the total below outstanding holds. Archiving blocks new sales and preserves existing holds. The product foreign key preserves reservation history.

New checkout allocates all lines in product ID order in a serializable transaction. Conditional writes move units from available to reserved, and the same transaction saves the attempt and coupon hold. The attempt key and unique reservation pair prevent duplicate allocation. PostgreSQL serialization conflicts and checkout key conflicts have bounded retries. Stripe requests run outside database transactions. Older Phase 5B attempts have no reservation marker and continue to use guarded payment-time deductions from available stock.

A reservation starts `ACTIVE` for 15 minutes by default. `STOCK_RESERVATION_MINUTES` accepts whole minutes from 1 to 60. After expiry, cleanup leases an attempt and moves its reservations to `CANCELLATION_PENDING`. The worker checks authoritative Stripe state. Processing and uncertain payments retain stock and coupon capacity. Verified success can capture active or cancellation-pending stock. Verified cancellation with no captured funds releases stock and coupon capacity once. Amount, identity, or stock conflicts create a staff-visible exception. Late success after release is held for review without automatic reallocation or refund.

A worker processes up to three attempts per invocation. The durable one-minute lease supports retry after interruption. Workers replay the original creation key for unlinked attempts within 23 hours. Older unlinked attempts require staff to verify the original Stripe intent in the Orders panel. This action checks checkout reference, currency, and amount against Stripe before linking it. If staff cannot establish the authoritative state, the hold remains pending. Reconciliation exceptions involving received funds require staff review. The system issues no refunds.
