# Public demo architecture

The public demo is an opt-in production-mode profile for a fictional Indian storefront. It uses the existing Phase 8D storefront, motion controls, catalog and server-side INR pricing. It is intended for a small, intermittent audience.

## Boundaries

- `SHOP_ENV=public-demo` and `SHOP_PUBLIC_DEMO=1` select the profile. The start wrapper validates the configuration and binds the provider's PORT. The local test override binds loopback and is forbidden on Render.
- The request proxy denies all routes and methods except an explicit storefront and demo API allowlist. Server actions are denied. Health and readiness return minimal status. The database marker and effective reader privileges are checked on demand before serving database-dependent requests. Process liveness does not query PostgreSQL.
- PostgreSQL must be named `shop_public_demo` and contain the operator-created marker in `shop_demo_control.control`. The application pool is capped at three connections per process with bounded queued queries and a five-second statement timeout. The on-demand readiness pool is capped at one connection with a short idle timeout. The reader has no ownership, memberships or effective write and DDL privileges, and can read only the required demo tables. Use a separately provisioned read-only database role. Generated Prisma queries explicitly select the public schema. The public profile avoids changing the pooled session search path.
- Catalog prices, shipping and illustrative GST are calculated on the server using existing pricing code. A quote hash is checked at simulation confirmation. The simulation performs no stock, coupon, payment or accounting writes.
- Orders and branding are encrypted and authenticated using a dedicated server secret in an HTTP-only, SameSite=Strict cookie. Sessions expire after two hours and hold at most three orders of eight lines. Older orders are removed when needed to fit the cookie size limit. Branding accepts plain text and predefined palettes only. Cart and wishlist remain in the visitor's browser storage. Clearing a demo session invalidates its browser cookie by replacement. Previously copied cookies remain valid until expiry or secret rotation.
- The merchant page is read-only. Fictional reporting examples live in the demo control record. No public staff accounts, payment evidence, statutory invoices or customer email are created.
- Provisioning is a separate operator action using a direct database connection. Startup never migrates or seeds. The guarded provisioner requires an operator-confirmed endpoint fingerprint, audits non-public schemas and relevant objects and records, uses a session advisory lock, runs committed migrations and inserts deterministic catalog records transactionally. Repeating it resumes the initialization without resetting records.

## Verification

Run the guarded local verification runner against a disposable loopback database named `shop_public_demo`. It provisions twice, builds the PostgreSQL production app, exercises Chrome and records local process measurements. See the [deployment guide](../guides/PUBLIC_DEMO_DEPLOYMENT.md). Screenshots and measurements are in [evidence](../evidence/phase8d1/).

The Render configuration is a preparation artifact. Applying it creates resources and requires owner authorization.

## Local resource evidence

The production-mode loopback run recorded the measurements in [local-metrics.json](../evidence/phase8d1/local-metrics.json). The test used 36 page requests in three waves of 12 and one optimized bundled backpack image request. The sampled CPU percentage sums process-level readings and can exceed 100% on the local multi-core machine. RSS is the sum of the launcher process tree and may double-count shared pages. The test ran on macOS with local PostgreSQL and does not emulate Render's CPU quota, network, container memory accounting or Neon wake latency. The measured peak leaves limited headroom against Render's 512 MB allocation. Verify actual memory and cold starts in the hosted service before inviting visitors.

The original Phase 8D.1 baseline recorded 527 ms to readiness, 217 MiB idle RSS, 419 MiB sampled peak RSS, and 455 ms for 36 requests in waves of 12. The bundled backpack image returned 8,322 bytes in 17 ms on loopback. The sampled process CPU sum reached 167.3% on the local machine. These figures leave little memory headroom and do not establish throughput on Render's 0.1 CPU allocation. Free-tier suitability is limited to a low-traffic preview until hosted measurements confirm it.

## Deployment hardening

Bundled WebP assets are served directly and the image optimizer is disabled for the public build. The public HTTP server holds a concurrency slot until each dynamic response finishes or closes. It bounds connections, request-body time, headers and response lifetime. Known static files and process liveness bypass the dynamic slots. Dynamic demo pages and API requests share bounded rate limits. API bodies have a size and read deadline, and simulated operations have a concurrency cap. Database query work has a bounded queue and wait time. These controls are per process and do not replace provider-level abuse protection.

Render probes process liveness at `/api/health`. Readiness is available on demand at `/api/ready` and is checked before database-dependent requests. The application schedules no periodic database probes. See the [deployment guide](../guides/PUBLIC_DEMO_DEPLOYMENT.md) for provider suspension limitations and operator recovery.

## Hardening measurements

The [new local run](../evidence/phase8d1-hardening/local-metrics.json) used a restricted reader through PgBouncer transaction pooling. It measured 680 ms startup, 169 MiB idle RSS, 365 MiB peak RSS and 441 ms for 36 requests at concurrency 12. The earlier baseline measured 527 ms, 217 MiB, 419 MiB and 455 ms respectively. These are single local observations and do not establish a performance improvement. The direct bundled image was 22,360 bytes versus 8,322 bytes from the previous optimizer.

The [limited runtime experiment](../evidence/phase8d1-hardening/simulated-limits.json) stopped and resumed the production server process group for 90 ms and 10 ms respectively, and sampled RSS with a 512 MiB watchdog. It reached 335 MiB peak RSS, took 8,827 ms to start and recorded 4,262 ms p95 for 12 page requests at concurrency four. Simulated checkout and 20 image requests passed. The [limited build experiment](../evidence/phase8d1-hardening/simulated-build.json) stopped the build after 4,599 ms when sampled RSS reached 539,968 KiB, above the watchdog threshold. The normal production builds passed separately.

The watchdog can miss peaks and summed RSS can double-count pages. Duty cycling does not enforce a CPU quota and multiple threads may run during each active window. PostgreSQL and PgBouncer ran outside the measured process group. Render build and runtime resource accounting may differ.
