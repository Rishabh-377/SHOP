# Production Deployment Guide: SHOP Platform

This guide details the exact steps for deploying the SHOP e-commerce platform to a production environment (such as Vercel, AWS ECS, Railway, or Render) with managed PostgreSQL and Stripe live keys.

Production release is on hold. Run [the local Phase 5E staging procedure](STAGING_PAYMENTS.md) and keep deployment triggers disabled.

---

## 1. Prerequisites & Provisioning

1. **Production Database**: Provision a managed PostgreSQL instance (e.g., [Neon](https://neon.tech), [Supabase](https://supabase.com), or AWS RDS).
2. **Stripe Account**: Access your live [Stripe Dashboard](https://dashboard.stripe.com) to retrieve your API credentials and register your production webhook endpoint.
3. **Hosting Platform**: Connect your GitHub repository to [Vercel](https://vercel.com) or your preferred hosting provider.

---

## 2. Environment Variables Configuration

Set the following environment variables in your production hosting dashboard:

| Variable | Description | Example / Note |
| :--- | :--- | :--- |
| `NODE_ENV` | Environment mode | `production` |
| `DATABASE_URL` | PostgreSQL connection pool URL | `postgresql://user:pass@ep-cool-db.neon.tech/shop?sslmode=require` |
| `AUTH_SECRET` | 32+ char random string for JWT signing | `openssl rand -base64 32` |
| `STRIPE_SECRET_KEY` | Live Stripe Secret Key | `sk_live_...` |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Live Stripe Publishable Key | `pk_live_...` |
| `STRIPE_WEBHOOK_SECRET` | Live Stripe Webhook Endpoint Secret | `whsec_...` |
| `NEXT_PUBLIC_APP_URL` | Canonical production domain | `https://www.yourdomain.com` |

---

## 3. Database Migration Path (SQLite &rarr; PostgreSQL)

Use the checked-in PostgreSQL schema and config. Confirm the target from the operator environment before applying migrations.

1. **Generate the client** with `npx --no-install prisma generate --config prisma.postgresql.config.ts`.
2. **Deploy checked-in migrations** through `scripts/deploy-migrations.sh` after backup and release approval. Configure a direct PostgreSQL connection for migrations and consider the deployment connection budget for the application pool.

3. **Provision administrators** using the [trusted operator procedure](../engineering/ARCHITECTURE.md#administrator-provisioning-and-session-cutover). The demo seed is restricted to local SQLite development.

---

## 4. Stripe Production Webhook Configuration

1. In the **Stripe Dashboard &rarr; Developers &rarr; Webhooks**:
2. Click **Add Endpoint** and enter your production URL:
   `https://www.yourdomain.com/api/webhooks/stripe`
3. Select the events to listen to:
   - `payment_intent.succeeded`
   - `payment_intent.payment_failed`
   - `payment_intent.canceled`
4. Copy the **Signing secret** (`whsec_...`) and set it as `STRIPE_WEBHOOK_SECRET`.

---

## 5. Pre-Flight Production Checklist

- [ ] All automated tests pass (`npm test`).
- [ ] TypeScript validation passes (`npx tsc --noEmit`).
- [ ] Production build compiles with zero errors (`npm run build`).
- [ ] `AUTH_SECRET` is a cryptographically strong 32+ character random string.
- [ ] Administrator accounts use unique provisioned credentials, and any previously seeded administrator has been remediated.
- [ ] HTTPS is enforced on custom domain with valid SSL certificate.
- [ ] Stripe live keys are tested with a \$1 real transaction and refunded.

## Phase 5B checkout schema and rollback

Apply the additive [PostgreSQL migration](../../prisma/migrations/20261208000000_checkout_financial_integrity/migration.sql) on an isolated staging database first. Generate the Prisma client against the target provider. For local SQLite, back up the database and apply [the SQLite SQL](../../prisma/checkout_financial_integrity_sqlite.sql) once, or synchronize an isolated development fixture with the default Prisma schema. Existing orders retain their records and prior access rules.

Drain or reconcile in-flight PaymentIntents before changing webhook consumers. Incoming paid events without a matching snapshot are held for staff review. Keep the new tables and their records for audit and recovery if the application is rolled back. Pause checkout and coordinate webhook replay and coupon reservations before rolling back to a build that does not read these tables. Do not drop the new tables or decrement reservation counters in bulk.

Verify successful, delayed, declined, canceled, and duplicate events in Stripe test mode, and run the concurrent coupon and webhook checks against isolated PostgreSQL. Reconciliation entries include the payment reference, event, expected and received values, and reason. Staff investigate using Stripe and the order records. Automatic refunds are outside the application workflow.

## Phase 5C stock migration and cleanup

Apply the [PostgreSQL stock migration](../../prisma/migrations/20261208010000_stock_reservations/migration.sql) after Phase 5B. For a backed-up local SQLite fixture, apply the [additive SQLite SQL](../../prisma/stock_reservations_sqlite.sql) once. Regenerate Prisma for the target provider. The migration preserves orders, previous attempts, and inventory counts. Existing counts become availability. Resolve any pre-existing negative balances by inventory audit before applying constraints.

Keep the reservations and counters through rollback. A pre-Phase 5C webhook would consume stock a second time for an already reserved checkout. Pause checkout and retire or reconcile all pending Phase 5C attempts before routing payment webhooks to a Phase 5B build.

Staff can run a batch in **Admin → Orders → Check up to three expired checkouts**. To run the authenticated job endpoint manually, configure the same random `STOCK_CLEANUP_TOKEN` of at least 32 characters on the service and in your operator environment. Set `SHOP_OPERATIONS_URL` to the approved HTTPS staging URL and run:

```sh
printf 'header = "Authorization: Bearer %s"\n' "$STOCK_CLEANUP_TOKEN" |
  curl --fail-with-body --silent --show-error --config - --request POST \
  "$SHOP_OPERATIONS_URL/api/internal/reservations/cleanup"
```

For hands-off cleanup, approved infrastructure must call the endpoint at least once per minute and monitor aging holds, processing delays, and batch backlog. This change activates no scheduler. For attempts marked `ATTACH_VERIFIED_INTENT`, find the original Stripe intent and submit its reference through the authorized Orders panel. An unverified intent leaves stock held. Refunds and paid exception disposition require an approved staff procedure.

### Disposable PostgreSQL verification

Start a local PostgreSQL 17 instance and create a dedicated database whose name starts with `shop_phase5c_`. The fixture role needs permission to create schemas in that database. Supply the loopback connection string through `SHOP_STOCK_POSTGRES_URL` and run:

```sh
npm run test:stock:postgres
```

The command creates a fresh schema, applies the Phase 5B migrations, seeds synthetic legacy records, applies the Phase 5C migration, and runs the reconciliation integration tests. The last-unit case uses separate backend connections and a synchronization barrier. The disposable database retains the test schema for inspection.

## Phase 5D runtime, reproducible build, and rollback

Use the Node 24 LTS patch from `.nvmrc` on CI and self-managed hosts. Vercel provides Node 24.x for builds and functions and manages patches. On the eventual staging host, record `node --version` and `npm --version` and confirm they satisfy `package.json`. [Vercel runtime support](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)

For a configured PostgreSQL staging build, run the following with disposable database and test-mode configuration. Schema generation prepares a client and does not migrate the database.

```sh
npm run security:lockfile
npm ci --ignore-scripts --no-audit --no-fund
npx --no-install prisma generate --config prisma.postgresql.config.ts
npm run build
```

Rollback by reverting the relevant checkpoint commit in a review branch. Treat the runtime pin, manifest, lockfile, client generation behavior, and CI commands as one compatibility set. Reinstall cleanly, regenerate for the target database, and repeat both audits and the regression checks. Leave application data and schema in place and follow the earlier checkout and webhook safeguards if rolling back across Phase 5B or 5C. The historical Phase 5C package graph contains known vulnerabilities and its CI used unsupported Node 20. Keep any rollback to that checkpoint isolated.

## Customer identity rollout

Back up the target database and verify restore access before deploying. Check for case-insensitive duplicate email addresses before migration. The new unique index rejects duplicates and the migration rolls back if one exists. Resolve duplicates with an explicit ownership review. For local SQLite, stop the dev server, run `npm run db:upgrade` and then `npm run db:check`. The demo launcher upgrades its own database. PostgreSQL staging applies the new migration via its existing deploy command. Existing users remain unverified.

Production mail uses `SHOP_MAIL_TRANSPORT=https`, `SHOP_MAIL_ENDPOINT`, `SHOP_MAIL_AUTH_TOKEN`, `SHOP_MAIL_FROM` and a trusted HTTPS `NEXT_PUBLIC_APP_URL`. The adapter accepts an authenticated JSON POST with `from`, `to`, `subject` and `text`; deliver through a configured provider and return a 2xx only after acceptance. Local capture is disabled in production. Stage provider delivery and nondelivery with synthetic addresses before launch. Configure trusted ingress as described in [Architecture](../engineering/ARCHITECTURE.md) and verify rate-limit behavior through that ingress.

## Phase 6 commerce rollout

Stop both local launchers before adding the SQLite ledger tables. Verify owner-only backups with SQLite integrity and foreign-key checks, run `npm run db:upgrade`, and compare existing rows. The demo launcher applies the same additive migrations to its isolated database. In PostgreSQL apply the ordered migrations through the staging runner before starting the matching application. Rollback should leave ledger evidence intact.

Keep `SHOP_ENABLE_STRIPE_TEST_REFUNDS=0` until rotated sandbox credentials and the two-administrator approval flow are verified. Merchant refund execution accepts sandbox credentials only in this phase. Subscribe the staged Stripe endpoint to `refund.created`, `refund.updated` and `refund.failed`. Validate both external-dashboard and application-initiated refunds before real deployment. [Stripe event types](https://docs.stripe.com/api/events/types)

For an approved private rehearsal configure `SHOP_OPERATIONS_TOKEN` with at least 32 characters. Call `POST /api/internal/commerce/maintenance` with its bearer token and monitor the same path with `GET`. The heartbeat is stale after five minutes without a successful run. Alert independently of the scheduled worker. Keep the token in private runtime configuration. No scheduler is started by the application. Local staging generates an isolated operator token and the fixture disables external payment calls.


## Prisma 7 rollback

The last verified pre-Prisma-7 main checkpoint is `464128bca90f48ada5a357876ee50a1e8af12d2a`. It includes the React, React DOM, type package, and GitHub Actions updates integrated into Phase 7.2.

1. For an approved emergency rollback of a release based on this migration, use that checkpoint's application and lockfile if it represents all otherwise approved changes. If later unrelated fixes must be retained, prepare a rollback branch from the affected release that reverses only the Prisma 7 changes. Preserve the other fixes, overrides, and CI checks when resolving conflicts and regenerating the lockfile.
2. Verify a protected recovery copy and rehearse with both provider configs as applicable. Install from the rollback lockfile with scripts disabled. Explicitly generate the Prisma 6 client from the selected schema, using `npm run prisma:generate` for SQLite or `npx --no-install prisma generate --schema prisma/schema.postgresql.prisma` for PostgreSQL. Build and run the rollback release checks before promotion.
3. Keep the database and current records in place. Phase 7.2 adds no applied schema migration. If the affected release includes later schema changes, review their compatibility separately before rollback. Preserve new financial and identity records if a separate data recovery operation becomes necessary.

Prisma 6 is unsupported. Use this as a temporary emergency measure and plan a return to the supported runtime once the incident is resolved. [Adapter details](../engineering/ARCHITECTURE.md#prisma-7-runtime)

### Rehearse Prisma rollback with disposable data

For compatibility evidence, install a separate checkout of the pre-migration checkpoint above with its locked Prisma 6 dependencies. Older Prisma 6 checkpoints can support historical comparisons. This fixture test does not choose the application or lockfile to use in an operational rollback. From the migration checkout run the following command.

```sh
node scripts/verify-prisma-rollback.cjs /absolute/path/to/prisma6/SHOP
```

The command creates its own SQLite file and checks both v6 and v7 writes with a final v6 client. It compares staff roles and session state, customer invalidation, guest scope and recovery, refund commitments, return quantities and restocking, inventory movements, and full relevant audit rows. For PostgreSQL set `SHOP_ROLLBACK_POSTGRES_URL` to a disposable loopback database named `shop_phase5c_<name>` with no URL options. The runner creates a new random schema there, verifies the migration table checksums, and leaves that schema for fixture inspection. Dispose of the isolated database after the rehearsal. Keep the connection string private.

## Next.js 16 framework rollback

The verified pre-framework baseline is `b1b50a330ae270de0079f4e6d7186dc3f52a6ebf`. This revision already contains Prisma 7.10.1, both accepted adapter fixes, and the earlier testing and Stripe dependency updates.

1. Review the incident and the changes since that baseline. Prepare a reviewed revert of the Phase 7.3 changes on current main to preserve unrelated updates. A previously built artifact from the exact baseline can be used temporarily if later changes are compatible and release approval is available.
2. Use the lockfile and launchers from the selected revision together. Install with `npm ci --ignore-scripts`, rebuild the locked SQLite addon when using SQLite, generate and verify the intended Prisma 7 client, and build in a clean directory. Run that revision’s lint, type, browser, database and build checks. Do not carry forward build artifacts or generated types between framework versions.
3. Preserve current databases and financial or identity records. Phase 7.3 contains no schema changes. Verify historical migration checksums and any later schema changes separately. Rehearse the rollback with disposable SQLite and PostgreSQL fixtures before an approved release.
4. Treat the previous framework and lint toolchain as temporary recovery. Restore the supported Next.js and ESLint toolchain after the incident is resolved. The separate historical Prisma compatibility rehearsal does not form part of this framework rollback.

## Staff MFA cutover

Apply the additive MFA migration and configure a separate MFA encryption key ring. Verify that a legitimate owner has activated and enrolled through trusted operator delivery before allowing merchant traffic. A rollback must preserve the MFA boundary or keep merchant access offline. [Rollout and recovery procedure](../engineering/PRIVILEGED_AUTHENTICATION.md#rollout-and-recovery)

### Phase 8A replacement-session correction

Apply the additive replacement-session migration before enabling the corrected build. It invalidates the earlier temporary enrollment challenges because their originating flows cannot be verified. Ask affected staff to restart activation, recovery enrollment or replacement as appropriate. Active authenticators, recovery codes and sessions remain available. [Staff authentication lifecycle](../engineering/PRIVILEGED_AUTHENTICATION.md#authentication-and-persistence)

## Phase 8B database compatibility

The INR phase adds PostgreSQL and standalone SQLite migrations. Rehearse them on copies. A rollback after INR catalog repricing must not run a USD-only application against the INR price rows. Follow the [cutover and rollback procedure](../engineering/INDIAN_COMMERCE.md#currency-and-cutover). INR provider payments and statutory document issuance are unavailable in this phase.

### Financial integrity before INR cutover

Export the current catalog and coupon policies, verify the pre-cutover backup, clear outstanding checkout and financial exceptions through their normal reconciliation workflows, and have staff reload open product and coupon forms after repricing. Archived USD listings remain historical and require a deliberately priced INR listing for renewed sale. Reports preserve unmatched records with reconciliation labels. See the [monetary limit and evidence policy](../engineering/INDIAN_COMMERCE.md#financial-integrity-review-corrections).

## Phase 8C sandbox rollback

Preserve the provider ledger and reconcile pending records before rolling back. See [Razorpay setup and rollback](RAZORPAY_SETUP.md).

### Razorpay sandbox recovery

Stop the sandbox before backup, preserve the original database and owner-only runtime metadata together, and keep the provider keys in their separate file. Verify open cases and pending refunds after resuming. See [Razorpay resume and rollback](RAZORPAY_SETUP.md#resume-backup-and-recovery).

## White-label deployment and recovery

Roll out the additive storefront migration before running the new application. Before rollout, verify a consistent database backup that includes the workspace, revisions and image bytes; keep service credentials and MFA encryption keys in the deployment’s secret store. Validate schema compatibility and repeat the restoration in isolation. Use the studio’s MFA-protected revision restore for public branding corrections. Application recovery must preserve financial and account writes made since the backup. See [white-label architecture](../engineering/WHITE_LABEL_ARCHITECTURE.md) and [merchant setup](MERCHANT_SETUP.md).
