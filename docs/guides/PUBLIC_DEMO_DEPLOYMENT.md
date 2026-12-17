# Public demo deployment

This is an owner-operated procedure. No cloud resources have been created or deployed by the implementation. Obtain explicit authorization before following the cloud steps. Do not enable automatic deploys, paid plans, payment integrations or production databases.

## Provider limits

Checked 17 December 2026. Recheck current terms and quotas before creating anything.

- [Render Free](https://render.com/docs/free) is intended for previews and hobby projects. Free web services spin down after 15 minutes without inbound traffic and can take about a minute to wake. A workspace shares 750 free instance hours each month. The filesystem is ephemeral and free services lack production guarantees.
- [Render pricing](https://render.com/pricing) and [bandwidth](https://render.com/docs/outbound-bandwidth) list 5 GB monthly outbound bandwidth for Hobby. [Build pipeline](https://render.com/docs/build-pipeline) lists 500 starter minutes monthly, 2 CPU and 8 GB RAM for builds. The [Render resource guide](https://render.com/articles/from-side-project-to-production-scaling-your-first-app) lists 512 MB RAM and 0.1 CPU for Free web services. With a payment method, excess usage can incur charges. Without one, limits can suspend services or new builds. Review billing settings and spend limits before enabling anything.
- [Neon Free](https://neon.com/docs/introduction/plans) lists 100 projects, 10 branches per project, 100 CU-hours per project monthly, 1 GB storage per project and 20 GB across projects, 5 GB public transfer per project and six hours of restore history up to 1 GB of changes. Free compute scales to zero after five minutes of inactivity. Exhausted compute or transfer can suspend the project until the next period. Free includes one manual snapshot.
- The plan is a zero-recurring-cost target within these limits. Account eligibility, acceptable use, quotas and provider terms can change. Review [Render terms](https://render.com/terms) and [Neon terms](https://neon.com/platform-terms). Free capacity is unsuitable for a production SLA.

## Prepare accounts and database

1. Create a free [Neon](https://console.neon.tech/) account and a new dedicated Free project. Name its database `shop_public_demo`. Choose a region near the intended Render region. Confirm the project is empty and has no operational data.
2. Obtain the direct connection string from the Neon console. Keep it in an owner-only terminal environment. Use a direct host without `-pooler` and TLS. Use the following commands from the reviewed checkout, with Node 24.24.0 and npm 11.

```sh
npm run security:lockfile
npm ci --include=dev --ignore-scripts --no-audit --no-fund
npm_config_build_from_source=true npm rebuild better-sqlite3 --foreground-scripts
read -rs 'SHOP_DEMO_DIRECT_DATABASE_URL?Direct demo database URL: '
export SHOP_DEMO_DIRECT_DATABASE_URL
export SHOP_DEMO_PROVISION=shop_public_demo
node scripts/public-demo-db.cjs
unset SHOP_DEMO_PROVISION SHOP_DEMO_DIRECT_DATABASE_URL
```

The command checks the database name and marker, applies committed PostgreSQL migrations and seeds synthetic data. It is resumable. An unmarked nonempty database is refused. Review migration status and seed output before proceeding. Do not run `db push`, reset commands or operational seed scripts.

3. Use a separate read-only role. In an authenticated direct operator psql session for this dedicated database, run the following SQL. Set the password with the interactive `\password` command so it never enters SQL history.

```sql
CREATE ROLE shop_public_demo_reader LOGIN;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE shop_public_demo TO shop_public_demo_reader;
GRANT USAGE ON SCHEMA public, shop_demo_control TO shop_public_demo_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA public, shop_demo_control TO shop_public_demo_reader;
ALTER ROLE shop_public_demo_reader IN DATABASE shop_public_demo SET default_transaction_read_only = on;
\password shop_public_demo_reader
```

Review inherited grants with `\du` and verify the reader cannot write. The role can read only the dedicated synthetic database. Use Neon’s pooled connection endpoint for the web runtime and the direct endpoint for migrations and backups. See [Neon pooling](https://neon.com/docs/connect/connection-pooling). Never put the operator URL in Render.

## Configure Render

1. Create a free [Render](https://dashboard.render.com/) account and select a Hobby workspace. Connect only the intended private GitHub repository. Review `render.yaml` before using Blueprints. Applying a Blueprint creates resources and can trigger an initial deployment. Obtain owner approval first.
2. For manual setup, create a Node web service on the reviewed branch or commit, select Free, and disable automatic deploys. Use the build and start commands in `render.yaml`. Set the health check to `/api/ready`. Choose a region near Neon. Disable preview environments and any deployment integrations.
3. Set the environment values from [the placeholder template](../../.env.public-demo.example). Set `DATABASE_URL` to the pooled read-only role URL with `sslmode=require`. Set `AUTH_SECRET` to a fresh 64–128 character hexadecimal value generated with `openssl rand -hex 48` in a private terminal. Set `NEXT_PUBLIC_APP_URL` to the exact HTTPS service origin. Do not set Stripe, Razorpay, mail, Sentry, staff or operator credentials. Do not set the local test flag.
4. Review free plan, usage and billing controls. Avoid adding a payment method if a hard zero-spend target is required. A service can become unavailable when free allowances run out. Render may require account verification under its current policies.
5. After explicit approval, manually deploy the reviewed commit. Wait for `/api/ready` to return 200. Check `/api/health`, browse and filter products, save a wishlist item, simulate checkout, inspect the private order history and try temporary branding in a second browser. Check `/admin` and `/api/checkout` return 404. Confirm no live payment or email is sent. Expect a cold start after idle.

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

Install Playwright Chromium with `npx playwright install chromium`, or set `SHOP_E2E_CHROME` to a system Chrome executable. The runner builds, provisions and verifies only the explicitly selected loopback database. It does not delete the database. Set `SHOP_PUBLIC_DEMO_EVIDENCE` and `SHOP_PUBLIC_DEMO_METRICS` to optional local output paths.
