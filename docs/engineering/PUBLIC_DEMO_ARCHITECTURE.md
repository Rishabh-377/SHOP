# Public demo architecture

The public demo is an opt-in production-mode profile for a fictional Indian storefront. It uses the existing Phase 8D storefront, motion controls, catalog and server-side INR pricing. It is intended for a small, intermittent audience.

## Boundaries

- `SHOP_ENV=public-demo` and `SHOP_PUBLIC_DEMO=1` select the profile. The start wrapper validates the configuration and binds the provider's PORT. The local test override binds loopback and is forbidden on Render.
- The request proxy denies all routes and methods except an explicit storefront and demo API allowlist. Server actions are denied. Health and readiness return minimal status. The database marker and read-only transaction setting are checked before serving application requests.
- PostgreSQL must be named `shop_public_demo` and contain the operator-created marker in `shop_demo_control.control`. The application pool is capped at three connections per process and readiness pools at one per module instance. Use a separately provisioned read-only database role. Generated Prisma queries explicitly select the public schema. The public profile avoids changing the pooled session search path.
- Catalog prices, shipping and illustrative GST are calculated on the server using existing pricing code. A quote hash is checked at simulation confirmation. The simulation performs no stock, coupon, payment or accounting writes.
- Orders and branding are encrypted and authenticated using a dedicated server secret in an HTTP-only, SameSite=Strict cookie. Sessions expire after two hours and hold at most three orders of eight lines. Older orders are removed when needed to fit the cookie size limit. Branding accepts plain text and predefined palettes only. Cart and wishlist remain in the visitor's browser storage. Clearing a demo session invalidates its browser cookie by replacement. Previously copied cookies remain valid until expiry or secret rotation.
- The merchant page is read-only. Fictional reporting examples live in the demo control record. No public staff accounts, payment evidence, statutory invoices or customer email are created.
- Provisioning is a separate operator action using a direct database connection. Startup never migrates or seeds. The guarded provisioner refuses unmarked nonempty databases, uses a session advisory lock, runs committed migrations and inserts deterministic catalog records transactionally. Repeating it resumes the initialization without resetting records.

## Verification

Run the guarded local verification runner against a disposable loopback database named `shop_public_demo`. It provisions twice, builds the PostgreSQL production app, exercises Chrome and records local process measurements. See the [deployment guide](../guides/PUBLIC_DEMO_DEPLOYMENT.md). Screenshots and measurements are in [evidence](../evidence/phase8d1/).

The Render configuration is a preparation artifact. Applying it creates resources and requires owner authorization.

## Local resource evidence

The production-mode loopback run recorded the measurements in [local-metrics.json](../evidence/phase8d1/local-metrics.json). The test used 36 page requests in three waves of 12 and one optimized bundled backpack image request. The sampled CPU percentage sums process-level readings and can exceed 100% on the local multi-core machine. RSS is the sum of the launcher process tree and may double-count shared pages. The test ran on macOS with local PostgreSQL and does not emulate Render's CPU quota, network, container memory accounting or Neon wake latency. The measured peak leaves limited headroom against Render's 512 MB allocation. Verify actual memory and cold starts in the hosted service before inviting visitors.

The last local run recorded 527 ms to readiness, 217 MiB idle RSS, 419 MiB sampled peak RSS, and 455 ms for 36 requests in waves of 12. The bundled backpack image returned 8,322 bytes in 17 ms on loopback. The sampled process CPU sum reached 167.3% on the local machine. These figures leave little memory headroom and do not establish throughput on Render's 0.1 CPU allocation. Free-tier suitability is limited to a low-traffic preview until hosted measurements confirm it.
