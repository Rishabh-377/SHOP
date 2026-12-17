# SHOP architecture

SHOP deploys as one Next.js **16.5.1** App Router application with React **19.3.1**, TypeScript, Tailwind CSS, and Lucide icons. Server components query Prisma **7.10.1** directly. Client components handle interactions, Zustand browser persistence, and Stripe Elements. Shared libraries cover authentication, validation, pricing helpers, logging, and monitoring.

| Location | Responsibility |
| --- | --- |
| `src/app` | Storefront, product details, checkout, wishlist, public tracking, accounts, and admin pages. |
| `src/app/actions/customer.ts`, `src/app/admin/actions.ts` | Form submissions, customer identity and addresses, catalog changes, fulfillment, and audit events. |
| `src/components`, `src/store`, `src/types` | Reusable UI, cart and wishlist state, and shared types. |
| `src/lib`, `src/proxy.ts` | Prisma, Stripe, Zod, bcrypt, signed JWT cookies, logging, rate limiting, SEO, and security headers. |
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
- `prisma/schema.prisma` defaults to SQLite. `prisma/schema.postgresql.prisma` and the PostgreSQL migration chain target staging and production. After a clean install, generate the client explicitly for the active provider. CI validates both schemas and tests the migration chain against disposable PostgreSQL. Hosting and deployment remain unverified.
- The original local SQLite audit passed integrity and foreign-key checks and counted 7 products, 2 users, 12 reviews, 3 coupons, and 0 orders.
- Identity uses bcrypt password hashes. Customers use versioned signed cookies. Staff use separately scoped restricted challenges, password and TOTP, and revocable database session records. Proxy adds the private response headers. Protected pages, operations and exports enforce the current database permissions. [Privileged authentication](PRIVILEGED_AUTHENTICATION.md)

## Configuration and operations

| Variables | Role |
| --- | --- |
| `DATABASE_URL`, `AUTH_SECRET` | Database connection and customer JWT signing. |
| `SHOP_MFA_KEYS`, `SHOP_MFA_ACTIVE_KEY` | Dedicated staff authenticator encryption key ring and active key ID. |
| `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET` | Matching Stripe environment, client integration, and signature verification. |
| `NEXT_PUBLIC_APP_URL`, `NODE_ENV`, `VERCEL_ENV`, `LOG_LEVEL` | Site URLs, runtime environment, strict validation switch, and log level. |
| `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN` | Optional server and browser monitoring configuration. |
| `BACKUP_DIR`, `BACKUP_RETAIN_DAYS` | Optional backup script destination and retention. |

Use names from [.env.example](../../.env.example) and configuration from the target environment. A configured local build needs explicit auth and Stripe values. Test fixtures suffice for compilation. An actual gateway test needs valid test-mode credentials and a reachable webhook. PostgreSQL tooling is required for backup and restore. See [deployment guidance](../guides/DEPLOYMENT.md) and [operations notes](../guides/PRODUCTION_INFRASTRUCTURE.md) for historical deployment plans.

## Administrator provisioning and session cutover

Run the provisioner from a trusted operator environment with the generated Prisma client for the target provider. Supply the authorized database connection and a password-manager-generated password through standard input. The command takes only the administrator email as an argument. This example uses a placeholder for the operator's secret manager command.

```sh
your-secret-manager-command | node scripts/provision-admin.cjs admin@example.com
```

The script normalizes email, requires at least 16 characters and accepts at most 72 UTF-8 bytes. It creates a new administrator with a bcrypt hash and refuses an existing identity. Before first sign-in, complete the independently verified [staff activation procedure](PRIVILEGED_AUTHENTICATION.md#rollout-and-recovery).

Staff use `shop_staff_challenge` during restricted authentication and `shop_staff_session` after TOTP verification. The eight-hour absolute and 30-minute idle limits are enforced against the database session. Legacy administrator cookies are cleared as staff sign in or sign out. Use HTTPS in production, coordinate MFA key custody across all instances, and finish the owner activation rehearsal during the approved cutover.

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

## Runtime and dependency trust

Node 24 LTS is pinned to 24.24.0 in `.nvmrc` for development and CI. Node 20 stopped receiving updates. See [dependency maintenance](DEPENDENCY_MAINTENANCE.md) for current pins, support status and the Prisma migration assessment. Next.js 15.5.29, React 19.2.9, Prisma 6.19.3, Stripe 22.5.0, jose 6.2.10, and Zod 4.6.6 were retained across Phase 5D. [Node release schedule](https://github.com/nodejs/Release) · [December 2026 Node security release](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases)

CI checks locked tarball origin and SHA-512 integrity and installs with lifecycle scripts disabled. Prisma client generation and Chromium installation are explicit. The app and browser job uses a temporary SQLite fixture. A separate job uses a digest-pinned PostgreSQL 17.12 container. GitHub Actions run with read-only repository contents and checkout leaves no credentials. CI consumes no database or Stripe secrets. Both production and full npm audits fail on advisories at low severity or higher. Any future policy exception requires an exact advisory ID, exposure assessment, mitigation, owner, and review date. There are zero exceptions at this checkpoint.

Three scoped override decisions remain in the lockfile:

- `next → postcss 8.5.26` preserves the Phase 4 patch for Next's nested version. Review the existing audit rationale before removal.
- `@prisma/config → effect 3.22.1` patches the Prisma 7 CLI/config graph. The earlier Prisma 6 deepmerge override is historical. [Prisma upgrade guide](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7)
- `@sentry/bundler-plugins → glob 14.0.6` patches the Sentry build tooling because the updated parent still requests glob 13. The bundler's named glob API and production build passed. Sentry event delivery remains a staging check.

Review each override by 2027-01-15. Refresh the parent package and remove the override once its native graph clears the audit and the relevant regression passes. The same review should schedule a supported ESLint and Next.js migration. ESLint 9 is out of support and is the newest major supported by the retained Next.js 15 lint configuration. [ESLint support](https://eslint.org/version-support/) · [Next.js support policy](https://nextjs.org/support-policy)

## Phase 5E local staging and telemetry

`npm run staging -- start` runs a production-mode application from an isolated copy on loopback, initializes a fresh PostgreSQL cluster, applies the actual migrations, and seeds synthetic product, coupon, customer, and administrator data. It requires Stripe sandbox credentials in a private ignored file. `start --fixture` runs without provider credentials and directs the Stripe server SDK to loopback. Each run has fresh application and cleanup credentials. Status and payment verification are local operator commands. This adds no diagnostics route. See the [staging runbook](../guides/STAGING_PAYMENTS.md).

Structured operational logs carry environment and correlation IDs for webhook retries, durable reconciliation outcomes, and cleanup runs. Sentry filters private request paths and Stripe return URL or breadcrumb references. Stripe and checkout exceptions are correlated through structured logs without sending the raw payment request or customer details. Existing admin data and mutations remain guarded by database-backed staff authorization. The current reconciliation records have no resolved status. Staff disposition is tracked outside the system until approved functionality is available.

The local staging launcher governs staging credential validation independently of the shared application defaults. The application's full missing-variable check in `src/lib/env.ts` is keyed to the Vercel production runtime. A self-managed rollout needs explicit preflight validation of its PostgreSQL connection, Stripe mode and endpoint signing secret, application origin, and authentication and cleanup secrets before traffic is enabled.

## Phase 5F customer identity

Customer registration and recovery return neutral public responses. The database keeps the customer ID stable and tracks mailbox verification and session version. Each identity challenge stores a digest, purpose, target, and expiry. Mailbox verification lasts up to 24 hours and resets last up to 30 minutes. A resend may supersede the prior challenge after 60 seconds. Redemption is transactional. Password resets, verified mailbox changes and global sign-out invalidate previous customer sessions. A mailbox change requires verification of the existing address and re-entry of the current password. Existing customers start unverified. Authenticated order access and guest checkout retain their existing authorization.

Shared rate limits use atomic database writes with HMAC-keyed identifiers and bounded expired-row cleanup. Without a trusted ingress header, requests share a fallback origin budget. To enable client IP budgets, configure a private `x-shop-*` header through `SHOP_TRUSTED_CLIENT_HEADER`; the ingress must strip incoming copies and overwrite the header with one validated IP. Use a consistent `AUTH_SECRET` and shared database on every app instance.

Saved addresses and wishlist rows are customer scoped. Default shipping changes are serialized and checkout copies the selected address into the order snapshot. The current schema supports a shipping default. On sign-in, active guest wishlist entries merge into the account up to the account limit and the browser list is cleared after success.

An already-authorized guest order browser can issue a 15-minute access code for that order. Another browser can redeem it at `/orders/recovery` to acquire the same scoped guest access. Redemption consumes the code and preserves order ownership. Historical orders without independent proof have no self-service or staff claim workflow.

## Phase 6 refund ledger

An order's refund ledger separates requests, approved pending activity, and terminal provider outcomes. Real requests require a paid CheckoutAttempt linked to the same order and remain in integer minor units. A serializable transaction locks the order when approving or reserving a commitment. Successful and outstanding ledger entries consume the captured balance. Refund approval requires a different database-verified administrator. Demo approval applies only to the isolated local demo and makes no provider call.

App-initiated Stripe refunds require explicit sandbox opt-in. Execution reads the PaymentIntent and captured charge, imports visible provider refunds, and uses a stable provider idempotency key. The runner commits the request and an execution lease before the network call. An interrupted response remains pending. It can be matched using the provider's refund metadata or safely retried before the key expires. The webhook retrieves the current refund and verifies it against the captured charge and the local order. Mismatches enter a separate immutable exception ledger for review. A refund never changes order totals, stock or coupon usage. [Stripe refunds](https://docs.stripe.com/api/refunds/create) · [Stripe idempotency](https://docs.stripe.com/api/idempotent_requests)

## Phase 6 returns and inventory

A return contains order-item claims and an append-only decision history. Purchase ownership is checked inside the transaction as well as at the request boundary. Requested, approved, received and resolved cases consume the claimed quantities. A rejected request releases its claim. The return window is configurable and the form makes merchant review explicit. For old delivered orders without a recorded delivery date the window starts at the recorded order date.

Staff separately record receipt, item inspection, and resellable inventory disposition. Restocking increments available inventory and preserves reservations. One unique adjustment per return item records the received quantity, approving actor and reason in the same transaction as the stock increment. Return submission and refund processing never change inventory.

## Phase 6 fulfillment and reconciliation

Order transitions take the same per-order lock as refunds and returns. A shipment requires preparation, verified payment evidence, and explicit carrier and tracking details. Unresolved financial exceptions, pending refund commitments and full refunds block shipment. Delivery records the time of the observation and starts the return window. Customer views select shipment events without private staff notes.

Payment and refund evidence stays immutable. A separate case record and append-only review history track acknowledgment, investigation, escalation, approval and resolution. Approval and resolution require current provider evidence matching an already-consistent local ledger. A second administrator must confirm the same evidence. Case review cannot mark a payment paid or edit refunds, order totals, stock or coupon usage.

## Phase 6 maintenance

`POST /api/internal/commerce/maintenance` requires a separate operator bearer token and creates a short database lease. A run processes up to three expired reservations and two eligible approved sandbox refunds. A failed or interrupted run can be reclaimed when its lease expires. Refund execution also holds its own retry lease and stops creating requests after the provider idempotency window approaches expiry. A refund with a known provider reference can still be checked. `GET` on the same authenticated endpoint reports stale heartbeats, pending refunds and unresolved cases. Logs contain reason codes and counts. Use a private scheduler and an independent heartbeat poller after approval.

## Phase 7A merchant permissions

Staff permissions come from the current database role, active state, password activation state and session version. Unknown or unassigned roles deny access. For existing Phase 6 administrators, the migration preserves their prior full authority under the Owner role. The migration preserves credentials, record IDs and audit history. Staff cookies issued before versioning require a fresh sign-in.

| Staff role | Effective scope |
| --- | --- |
| Owner | All merchant permissions, including staff and store settings |
| Manager | Catalog, stock, orders, fulfillment, returns, customers, coupons, reporting, exports and activity. Can request refunds. |
| Catalog | Products, categories, stock, product/inventory exports and return stock disposition |
| Fulfillment | Order and shipment operations, returns review |
| Support | Orders, returns, customers and reconciliation read access |
| Finance | Orders, reporting, financial exports, refund requests and independent approval, reconciliation review |
| Analyst | Reporting and authorized aggregate exports |

Owners re-enter their current password to provision, change roles, suspend, enable or revoke other staff accounts. Staff replace temporary passwords before gaining merchant access. The same transaction records the change and advances the session version. A staff member cannot suspend or demote their own account. The service checks owner status and protects the final active owner during concurrent changes. Refund and reconciliation still require distinct participants where provider funds or resolution are involved.

Privileged TOTP enrollment and recovery remain a production release gate. This phase preserves bcrypt password authentication, rate limits, the existing signed cookie boundary and database-backed session revocation.

## Phase 7B merchant reporting

Analytics accepts preset periods or a validated inclusive custom date range of up to 90 days in UTC. Captured sales require both a paid order and a matching paid checkout ledger entry. The isolated commercial demo separately reports only sample orders and refunds. Confirmed refunds use the ledger confirmation date, so a reporting period may include refunds for earlier sales. Currency groups are independent and money is represented in integer minor units. Top products and category value use purchase-line snapshot prices. Category names are current catalog categories, and merchandise value is before discounts, shipping and refunds. Recorded delivery dates are used for delivery volume. Older delivered orders without a recorded date remain visible in order history.

CSV exports require both the export permission and the data permission for each report. Exports are private, audited, limited to 1,000 records, and omit customer emails, addresses, and payment references. Text capable of starting a spreadsheet formula is escaped.

### Catalog and inventory

The merchant CSV importer accepts 1–100 UTF-8 rows up to 128 KiB. The template defines SKU, slug, title, description, integer minor-unit price, available stock, category slug, local image path and active flag. Creation rejects existing identifiers. Updates require an exact SKU and slug match. An optional available quantity in update mode must match the current stock. Reviewed rows are revalidated on confirmation inside the write transaction. Existing remote images and rows without a SKU should be reviewed before re-importing exports.

The inventory ledger holds separate changes to available and reserved quantities. A reservation moves available units into reserved stock. Capture subtracts the reserved units and release returns them to availability. Staff adjustments compare the previous on-hand quantity and leave active holds intact. Return restocking and its movement commit together. The additive migration records one opening balance per existing product using the actual available and reserved balances at migration time. Earlier movement history remains unknown.

### Merchant customer support

The customer directory uses the customer ID on each order, never the order email, to associate purchases. The directory does not select passwords, private addresses, sessions or recovery tokens. Captured totals require matching durable payment evidence in regular environments. The local demo uses only synthetic orders and refunds. Confirmed refunds are grouped by the corresponding capture currency. New customers registered in the last 30 days, returning customers have at least two captured orders, frequent purchasers have at least five, and the recent-return segment uses requests from the last 90 days. Staff can direct customers to the existing recovery page or open orders under their own merchant permissions.

### Merchant staff permissions

| Role | Merchant access |
| --- | --- |
| Owner | All merchant permissions, including staff and store settings. |
| Manager | Catalog, inventory, orders, fulfillment, returns, refund requests, reconciliation review, customers, analytics, exports, activity, categories and coupons. |
| Catalog | Catalog, categories, inventory, inspection history and approved return restocking, plus catalog and inventory exports. |
| Fulfillment | Orders, shipment updates, and return operations. |
| Support | Orders, customer directory, return operations and reconciliation review. |
| Finance | Orders, refunds, reconciliation, analytics and eligible exports. Refund requests and approvals require separate actors on the same refund. |
| Analyst | Analytics and sales exports. |

Each role can open Overview. The server resolves the current stored session version, role and account status. Owner-only staff administration requires the owner's current password. Newly provisioned staff rotate their temporary password at first login. Owners can revoke active sessions. Customer and staff recovery stay separate. Privileged MFA enrollment, enforcement and recovery codes require a separate release checkpoint.

### Store settings and activity

Merchant settings use a singleton row. Without that row, the existing environment branding and default inventory threshold of five apply. A per-product threshold overrides the store default. Branding, announcements and public policies render as plain text. The settings form stores notification preference, while order email delivery remains unconfigured. Checkout continues to use USD and support US shipping addresses.

Reporting dates and date-filtered exports use a single configured UTC offset. The offset is fixed year-round in 15-minute increments and does not follow daylight saving automatically. SQLite normalizes both legacy text timestamps and integer timestamps to the configured day. PostgreSQL persists UTC timestamps and applies the offset at query time. Staging starts PostgreSQL with a UTC session default. Configure production PostgreSQL to store UTC timestamps before importing records.

Merchant activity reads an allowlisted view of the audit table and the historical return and reconciliation event tables. It displays timestamps, action and staff and target IDs. It omits notes, arbitrary JSON, IP addresses, credential material and account email addresses. Only roles with audit access can open the page.

### Phase 7 local recovery

Stop the affected SHOP launcher before changing either SQLite database. Back up each local database to a private directory using the SQLite backup API and verify integrity and foreign keys before applying migrations. Run `npm run db:upgrade` and `npm run db:check` for development. The demo launcher applies the same commerce changes before building. Backups of the two local databases from immediately before the ledger and merchant settings migrations are in `~/.local/share/shop-demo/backups/phase7-before-ledger-and-settings`. The original records and values matched their backups immediately after migration. To roll back, select the matching code checkpoint and keep the newer database as a separate protected recovery copy before restoring a verified backup. Restore only with owner approval after accounting for writes made after the backup. Never use schema reset as a rollback.


## Prisma 7 runtime

The paired CLI, generated client and adapters use stable Prisma 7.10.1. The SQLite CLI reads `prisma7.config.ts` and PostgreSQL reads `prisma.postgresql.config.ts`. CLI database commands take an explicitly provided `DATABASE_URL`. The local launchers force their separate SQLite paths and staging provides a fresh loopback PostgreSQL URL. Generating either client produces the selected provider's ignored `src/generated/prisma` output. Reinstall from the lock and generate the correct provider before building the app.

SQLite uses `better-sqlite3` with the existing Unix-millisecond timestamp format. Rebuild that single locked native addon from source after a scripts-disabled npm install. Keep SQLite for local development and demo. A connection-local queue keeps normal statements from joining another request's interactive transaction. A 100 ms synchronous busy timeout limits blocking between processes. Existing serializable transaction and retry policies remain in effect.

PostgreSQL uses `pg`. Each client owns a pool with a limit of ten connections, five-second connect timeout and ten-second idle timeout. The driver sets the validated schema as the connection search path for existing raw SQL and uses UTC. Factor the number of running app processes into the deployment connection budget. Before hosted release, verify pool sizing and trusted TLS against the approved infrastructure. Operator, test and staging clients disconnect after use.

The Prisma change requires no database reset or data rewrite. Keep the original migration files. Check [deployment rollback](../guides/DEPLOYMENT.md#prisma-7-rollback) and [dependency status](DEPENDENCY_MAINTENANCE.md#prisma-7-checkpoint).


### Prisma adapter failure handling

SQLite keeps the connection queue until the adapter has executed a successful COMMIT or ROLLBACK. A failed COMMIT triggers rollback before queued statements resume. Failed rollback or uncertain initialization retires the connection and rejects queued work. The pinned driver reports SQLite contention as `SocketTimeout` with `SQLITE_BUSY`. Raw queries can surface that signal under Prisma `P2010`. The stock retry policy stays bounded to explicit conflict codes and does not replay busy errors.

Generated ORM queries and raw PostgreSQL statements use the same exact case-sensitive schema. The adapter quotes validated identifiers in the startup search path and refuses the URL `options` parameter. Local launchers regenerate SQLite and check the provider before starting. Staging verifies the generated PostgreSQL provider before migration and application startup.

## Next.js 16 runtime

The Node.js Proxy applies the same route matcher, security policies and private response headers as the former Middleware. Server-side guards still enforce ownership, staff permissions and session revocation at the actual read or write. Request APIs already awaited dynamic request data. The app keeps the existing dynamic rendering boundaries and uses neither Cache Components nor a shared cache for session-specific data.

Turbopack builds both Prisma targets. Local development writes to `.next/dev`, production SQLite builds use `.next`, and commercial demo builds use `.next-demo`. PostgreSQL staging copies tracked sources into an isolated checkout, generates its PostgreSQL client there and builds its own `.next`. Prisma-generated clients, Next.js route types and build outputs are regenerated for the target environment.

Sentry 10 starts browser instrumentation in `instrumentation-client.ts` with a public DSN only. Server instrumentation uses the server DSN and retains private-request suppression. Browser and server callbacks keep PII disabled and filter private transactions and breadcrumbs. Build-time Sentry source-map generation, publication, release creation and plugin telemetry are disabled. [Sentry manual setup](https://docs.sentry.io/platforms/javascript/guides/nextjs/manual-setup/)

## Privileged staff authentication

Staff authenticate with a password and TOTP. Restricted challenges precede enrollment and returning staff verification. Merchant authorization uses revocable database sessions and keeps the existing role permissions. See the [threat model and operating procedures](PRIVILEGED_AUTHENTICATION.md).

## Indian commerce

USD remains the existing Stripe checkout currency. Phase 8B stores explicit catalog, coupon and order currency, keeps historical USD attempts, and adds separate Indian configuration, effective-dated classifications and immutable financial documents. The Indian quote engine shares stock and coupon validation with checkout. Its INR completion path is synthetic and restricted to the loopback demo profile. See [Indian commerce](INDIAN_COMMERCE.md).

## Razorpay test payments

See [payment architecture](PAYMENT_ARCHITECTURE.md) for checkout evidence, stock holds and the INR sandbox scope.

## Storefront design and merchant branding

The storefront combines App Router server content with a client GSAP enhancement. The admin branding namespace exposes a guarded studio and draft preview. Public metadata, policy routes, branding image routes and supported email subjects read the published profile. See [white-label architecture](WHITE_LABEL_ARCHITECTURE.md) for models, endpoints, isolation and backup, and the [motion system](../design/MOTION_SYSTEM.md) for responsive behavior and cleanup.
