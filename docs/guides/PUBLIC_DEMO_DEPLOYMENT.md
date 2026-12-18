# Database-free public demo deployment

Phase 8D.2 packages the synthetic catalog, Indian commerce settings, merchant examples and original artwork with the application. Visitors can browse and simulate checkout. The public service needs neither a database nor payment, email, staff or telemetry credentials. Operational commerce retains its PostgreSQL architecture and release gates.

## Local verification

Use the Node version in [the runtime pin](../../.nvmrc) and install the locked dependencies. Install Chromium with Playwright or set `SHOP_E2E_CHROME` to a system Chrome executable.

```sh
npm run security:lockfile
npm ci --include=dev --ignore-scripts --no-audit --no-fund
npx --no-install playwright install chromium
SHOP_PUBLIC_DEMO_LOCAL_TEST=1 node scripts/run-public-demo-verification.cjs
```

The runner generates Prisma source for compilation of the shared application, builds Next.js and runs the loopback journey. A fresh dependency cache may fetch the pinned Prisma schema engine during source generation. These steps use no database credentials or database connections. The build and server are tested with their outbound sockets blocked. Turbopack can use its narrowly scoped loopback worker channel during compilation. The test rejects database credentials at startup and exercises two GST destinations, browsing, private simulated orders, branding, mobile and resource controls. Set `SHOP_PUBLIC_DEMO_EVIDENCE` and `SHOP_PUBLIC_DEMO_METRICS` to optional local output paths.

The earlier PostgreSQL profile remains a separate `--postgres` test against a disposable loopback database. It exercises the original restricted reader through PgBouncer. See [architecture and verification](../engineering/PUBLIC_DEMO_ARCHITECTURE.md) for the separate procedure.

## Render configuration

1. Obtain independent CTO review and explicit owner authorization before creating or deploying a service. Applying [the Blueprint](../../render.yaml) can create resources and trigger an initial deployment.
2. Select a Free Node web service with automatic deployment disabled. Point it only at the approved commit and leave preview deployments disabled. Use the locked build command and `npm run start:public-demo` from the Blueprint.
3. Configure the exact HTTPS origin and a fresh dedicated `AUTH_SECRET` generated with `openssl rand -hex 48`. Use [the public environment template](../../.env.public-demo.example). Keep database URLs, provider credentials, mail settings and the loopback verification flags out of the service environment and build.
4. Configure Render to probe `/api/health`. It reports process liveness. Check `/api/ready` as part of manual acceptance. It checks the profile and the bundled catalog and returns 503 when readiness fails. Smoke-test simulated checkout, separate browser sessions, and a denied operational route before inviting visitors.

## Free tier and resource limits

Render Free web services spin down after 15 minutes without inbound traffic. Render documents that a subsequent cold start can take about a minute. The free instance-hour allowance is shared across the workspace. Build minutes and outgoing bandwidth also count against workspace allowances. Review the dashboard's current compute allocation, billing settings and suspension rules before activation. Avoid recurring external probes that keep an idle demo awake. [Free instance limits](https://render.com/docs/free) · [Render health checks](https://render.com/docs/health-checks)

SHOP caps concurrent dynamic responses, connection count, body size and read time, response duration and per-process request rates. The image optimizer is disabled and original bundled WebP files are served directly. The demo uses a small fixed catalog and ships without a writable datastore. Local measurements characterize the built application on loopback. Hosted memory, CPU and cold starts remain acceptance gates.

## Rollback and incident response

Suspend traffic if readiness fails, a secret appears in configuration, or an unexpected egress or abuse pattern is observed. Inspect Render configuration and logs without copying credentials or visitor cookies. Remove any operational environment values and rotate an exposed operational secret through its owning service. Rotate the demo session secret when visitor session integrity is in doubt. Rotation invalidates private simulated orders and branding held in existing cookies.

Roll back only to a previously approved **database-free** build of this service. Render Free limits rollback to the two previous deploys. If there is no suitable build, keep the service suspended. The catalog is versioned in Git and ships with the application. No database restoration is part of demo rollback. [Render rollback limits](https://render.com/docs/free)
