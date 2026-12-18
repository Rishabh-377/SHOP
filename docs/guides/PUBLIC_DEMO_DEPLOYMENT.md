# Public demo deployment

This is an owner-operated procedure. No cloud resources have been created or deployed by the implementation. Obtain explicit authorization before following the cloud steps. Do not enable automatic deploys, paid plans, payment integrations or production databases.


> **Deployment blocked pending architecture approval.** Neon retains `PUBLIC EXECUTE` on built-in large-object functions and customers cannot revoke it. The current reader audit rejects these grants. The PostgreSQL procedure below is for compatible disposable or explicitly approved environments. [Neon database access documentation](https://neon.com/docs/manage/database-access#built-in-function-privileges)

## Public demo architecture options

- **Bundled synthetic catalog (recommended).** Ship immutable synthetic products and commerce configuration with the public demo. Keep checkout, order history and branding simulated in bounded visitor sessions. This removes the database service and credentials from the public tier. The operational store continues using PostgreSQL and its existing release gates. Implementation requires owner approval and separate browser, isolation and resource verification.
- **Provider-enforced read-only PostgreSQL.** A provider-managed replica or restricted interface could supply the catalog without a writable public connection. The current audit rejects recovery servers and checks effective privileges. This option would require a separately reviewed enforcement model and proof of stable zero-cost availability. A session read-only setting cannot meet the existing gate.
- **Alternative free PostgreSQL host.** Hosted Supabase restricts superuser and provider-owned objects. Its free plan alone does not establish the required built-in grants can be revoked. A PostgreSQL instance on an eligible OCI Always Free VM can give its operator control over the installation, with capacity, reclamation, patching and monitoring tradeoffs. Availability and total cost remain unverified. [Supabase role limits](https://supabase.com/docs/guides/database/postgres/roles-superuser) · [OCI Always Free limits](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)

## Provider limits

Checked 17 December 2026. Recheck current terms and quotas before creating anything.

- [Render Free](https://render.com/docs/free) is intended for previews and hobby projects. Free web services spin down after 15 minutes without inbound traffic and can take about a minute to wake. A workspace shares 750 free instance hours each month. The filesystem is ephemeral and free services lack production guarantees.
- [Render pricing](https://render.com/pricing) and [bandwidth](https://render.com/docs/outbound-bandwidth) list 5 GB monthly outbound bandwidth for Hobby. [Build pipeline](https://render.com/docs/build-pipeline) lists 500 starter minutes monthly, 2 CPU and 8 GB RAM for builds. The [Render resource guide](https://render.com/articles/from-side-project-to-production-scaling-your-first-app) lists 512 MB RAM and 0.1 CPU for Free web services. With a payment method, excess usage can incur charges. Without one, limits can suspend services or new builds. Review billing settings and spend limits before enabling anything.
- [Neon Free](https://neon.com/docs/introduction/plans) lists 100 projects, 10 branches per project, 100 CU-hours per project monthly, 1 GB storage per project and 20 GB across projects, 5 GB public transfer per project and six hours of restore history up to 1 GB of changes. Free compute scales to zero after five minutes of inactivity. Exhausted compute or transfer can suspend the project until the next period. Free includes one manual snapshot.
- The plan is a zero-recurring-cost target within these limits. Account eligibility, acceptable use, quotas and provider terms can change. Review [Render terms](https://render.com/terms) and [Neon terms](https://neon.com/platform-terms). Free capacity is unsuitable for a production SLA.

## Prepare accounts and database

1. For a compatible PostgreSQL 17 environment, verify the dedicated empty database is named `shop_public_demo` and that the operator can manage the required grants.
2. Obtain the direct connection string for the dedicated database. Keep it in an owner-only terminal environment. Use a direct host without `-pooler` and TLS. Use the following commands from the reviewed checkout, with Node 24.24.0 and npm 11.

```sh
npm run security:lockfile
npm ci --include=dev --ignore-scripts --no-audit --no-fund
npm_config_build_from_source=true npm rebuild better-sqlite3 --foreground-scripts
read -rs 'SHOP_DEMO_DIRECT_DATABASE_URL?Direct demo database URL: '
export SHOP_DEMO_DIRECT_DATABASE_URL
node scripts/public-demo-db.cjs --inspect
# Confirm the direct endpoint and database in the provider console first.
read -r 'SHOP_DEMO_DATABASE_FINGERPRINT?Verified database fingerprint: '
export SHOP_DEMO_DATABASE_FINGERPRINT
export SHOP_DEMO_PROVISION=shop_public_demo
node scripts/public-demo-db.cjs
unset SHOP_DEMO_PROVISION SHOP_DEMO_DATABASE_FINGERPRINT SHOP_DEMO_DIRECT_DATABASE_URL
```

The inspection command prints a fingerprint of the direct endpoint, port, database name and database OID. Verify the project and endpoint in the provider console before entering the fingerprint. It binds subsequent runs to that observed database identity. It does not establish provider ownership by itself. Provisioning compares PostgreSQL 17 catalog signatures against pristine, marker-only and applied-migration reference states before creating the marker or applying migrations. It checks the historical migration checksums and exact synthetic records, including per-product tax classifications. Completed seeds must contain the entire expected fixture. An unmarked nonempty database is refused. A valid marker with incomplete seeding or completed migrations can resume. An unfinished or failed Prisma migration is refused. Inspect migration status and the backup with the operator before any manual recovery. Do not run `db push`, reset commands or operational seed scripts.

3. Use PostgreSQL 17 and a separate read-only role. In an authenticated direct operator psql session for this dedicated database, run the following SQL. Set the password with the interactive `\password` command so it never enters SQL history.

```sql
CREATE ROLE shop_public_demo_reader LOGIN;
REVOKE TEMPORARY ON DATABASE shop_public_demo FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION pg_catalog.lo_create(oid), pg_catalog.lo_creat(integer), pg_catalog.lo_from_bytea(oid, bytea), pg_catalog.lo_import(text), pg_catalog.lo_import(text, oid), pg_catalog.lo_put(oid, bigint, bytea), pg_catalog.lo_unlink(oid), pg_catalog.lowrite(integer, bytea), pg_catalog.lo_truncate(integer, integer), pg_catalog.lo_truncate64(integer, bigint) FROM PUBLIC;
-- Run as the role that owns future migration functions.
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
GRANT CONNECT ON DATABASE shop_public_demo TO shop_public_demo_reader;
GRANT USAGE ON SCHEMA public, shop_demo_control TO shop_public_demo_reader;
GRANT SELECT ON public.categories, public.products, public.coupons,
  public.indian_commerce_settings, public.product_tax_classifications,
  public.merchant_settings, public.storefront_workspace, public.storefront_revisions,
  shop_demo_control.control TO shop_public_demo_reader;
ALTER ROLE shop_public_demo_reader IN DATABASE shop_public_demo SET statement_timeout = '5s';
\password shop_public_demo_reader
```

The dedicated database operator must be authorized to revoke the listed built-in large-object functions. Some managed providers restrict changes to system functions. If these revocations cannot be applied, the reader audit fails closed and the deployment remains blocked pending a provider-supported equivalent. Do not grant the runtime elevated privileges to work around this.

Create the role without memberships or elevated attributes. Review inherited grants with `\du` and verify the reader cannot write or create temporary objects. The application audits effective grants, ownership, role memberships, allowed reads and the statement timeout. Repeat the grants and audit after migrations. Existing reader roles should be inspected before reuse. The role can read only the dedicated synthetic database. Use a verified transaction-pool endpoint for the web runtime and the direct endpoint for migrations and backups. Never put the operator URL in Render.

## Configure Render

1. Create a free [Render](https://dashboard.render.com/) account and select a Hobby workspace. Connect only the intended private GitHub repository. Review `render.yaml` before using Blueprints. Applying a Blueprint creates resources and can trigger an initial deployment. Obtain owner approval first.
2. For manual setup, create a Node web service on the reviewed branch or commit, select Free, and disable automatic deploys. Use the build and start commands in `render.yaml`. Set the health check to `/api/health`. Choose a region near the approved backend, if applicable. Disable preview environments and any deployment integrations.
3. Set the environment values from [the placeholder template](../../.env.public-demo.example). Set `DATABASE_URL` to the pooled read-only role URL with `sslmode=require`. Set `AUTH_SECRET` to a fresh 64–128 character hexadecimal value generated with `openssl rand -hex 48` in a private terminal. Set `NEXT_PUBLIC_APP_URL` to the exact HTTPS service origin. Do not set Stripe, Razorpay, mail, Sentry, staff or operator credentials. Do not set the local test flag.
4. Review free plan, usage and billing controls. Avoid adding a payment method if a hard zero-spend target is required. A service can become unavailable when free allowances run out. Render may require account verification under its current policies.
5. After explicit approval, manually deploy the reviewed commit. Check `/api/health` for process liveness and request `/api/ready` manually to verify database readiness. Check browse and filter products, save a wishlist item, simulate checkout, inspect the private order history and try temporary branding in a second browser. Check `/admin` and `/api/checkout` return 404. Confirm no live payment or email is sent. Expect a cold start after idle.

## Backup, recovery and rollback

- Use an owner-controlled direct connection with `pg_dump --format=custom --file=shop-public-demo.dump` in a private directory. Supply connection settings through protected environment variables or a permission-restricted PostgreSQL service file. Encrypt and restrict the dump. Test restoration in an independently approved, empty dedicated demo database.
- For recovery, restore the dump into a new dedicated database named `shop_public_demo` with `pg_restore --exit-on-error`. Verify the marker, migrations and synthetic catalog, recreate read-only grants and switch the pooled runtime URL only after approval. Keep the prior database for recovery.
- For a controlled reset, provision a new empty dedicated project and switch only after verification. The application contains no reset endpoint or destructive reset command.
- For application rollback, disable traffic or manually suspend the service, select the last approved compatible Render deploy, and verify readiness before resuming. Free Render rollbacks are limited to the two most recent previous deploys. If schemas are incompatible, restore a compatible backup into a separate database. Do not reverse historical migrations. Rotate the session secret to invalidate visitor sessions if needed.

### Protected backup commands

Configure owner-only PostgreSQL service entries named `shop_public_demo_operator` and `shop_public_demo_restore` in a permission-restricted service file. Point the restore entry at a separately approved, empty demo database. Verify each target before using it.

```sh
umask 077
PGSERVICE=shop_public_demo_operator pg_dump --format=custom --file=shop-public-demo.dump
pg_restore --list shop-public-demo.dump
PGSERVICE=shop_public_demo_restore pg_restore --exit-on-error --no-owner --no-acl --dbname=shop_public_demo shop-public-demo.dump
```

Run the restore command only after confirming the destination is the new empty demo database. Reapply the reader grants after restoration. Store the dump encrypted and outside the repository.

## Local verification

Use an isolated PostgreSQL instance with a database named `shop_public_demo`. Never point the following command at a cloud or operational database.

```sh
export SHOP_PUBLIC_DEMO_LOCAL_TEST=1
export SHOP_DEMO_DIRECT_DATABASE_URL='postgresql://fixture:fixture@127.0.0.1:55487/shop_public_demo'
node scripts/run-public-demo-verification.cjs
unset SHOP_PUBLIC_DEMO_LOCAL_TEST SHOP_DEMO_DIRECT_DATABASE_URL
```

Install Playwright Chromium with `npx playwright install chromium`, or set `SHOP_E2E_CHROME` to a system Chrome executable. The runner provisions only the explicitly selected loopback database and creates a separate restricted reader. It exercises the browser using that reader. Set `SHOP_DEMO_TEST_PGBOUNCER` to a local PgBouncer executable to test transaction pooling. Set `SHOP_PUBLIC_DEMO_SIMULATE_LIMITS=1` for the optional process-group duty-cycle and sampled RSS experiment. Set `SHOP_PUBLIC_DEMO_MEASURE_BUILD=1` to also measure the build under the watchdog. This can stop the build and leave incomplete local build artifacts, so run a normal build afterward. The experiment is not a container quota. It does not delete the database. Set `SHOP_PUBLIC_DEMO_EVIDENCE` and `SHOP_PUBLIC_DEMO_METRICS` to optional local output paths.

## Health and compute

Render checks `/api/health` without opening a database connection. `/api/ready` performs an on-demand privilege and marker check, cached for up to 60 seconds. Database-dependent requests fail closed when the check fails. Do not configure a recurring probe against readiness or the storefront. Neon can suspend idle compute according to its plan and configuration. Visitors may encounter a wake delay and requests can fail while it wakes. Traffic, external probes and retained connections can affect suspension. Monitor actual usage in the provider console.

The public pool uses at most three application connections, short idle timeouts, bounded query queues and a five-second role statement timeout. Use the pooled URL for the reader and the direct URL for the operator. Avoid connection URL options that alter session state. Test the provider's transaction pooling and timeout behavior after configuration. Local PgBouncer verification cannot establish Neon-specific behavior.

See [Neon scale to zero](https://neon.com/docs/introduction/scale-to-zero), [Neon pooling](https://neon.com/docs/connect/connection-pooling) and [Render health checks](https://render.com/docs/health-checks).

## Refresh provisioning schema signatures

When PostgreSQL migrations change, create an empty disposable loopback PostgreSQL 17 database named `shop_public_demo_schema_reference`. Set the direct demo URL to that reference database, and set `SHOP_PUBLIC_DEMO_LOCAL_TEST=1` and `SHOP_DEMO_SCHEMA_GENERATE=empty-disposable`. Run `node scripts/generate-public-demo-schema.cjs` and review its JSON output before replacing `scripts/public-demo-schema-manifest.json`. The generator applies the historical SQL only to that reference database and refuses an initialized schema. Re-run the complete public demo verification with the resulting manifest.
