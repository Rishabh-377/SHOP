# Public demo architecture

Phase 8D.2 uses the existing storefront and motion system with a fixed synthetic catalog. `SHOP_ENV=public-demo` and `SHOP_PUBLIC_DEMO=1` select this profile. Validation requires production mode, disabled payments and mail, a trusted origin and a dedicated secret. Database and provider settings are rejected. The public launcher validates configuration and the build profile marker, applies the request gate and binds the provider PORT. A guarded local flag binds loopback.

## Data and behavior

- The catalog, commerce configuration, tax classifications and merchant examples are loaded from versioned fixtures. Catalog records referenced by the demo are immutable. Browsing, search, filters and product details read only these records. Artwork is served from bundled original WebP files.
- Bundled pricing and operational pricing use the same integer calculation and quote hashing, with separate read sources. Simulated INR checkout validates the current quote, computes destination-specific GST and records a synthetic confirmation. The simulation makes no inventory, coupon, payment, accounting or fulfillment writes.
- Visitor orders and branding are encrypted and authenticated in an HTTP-only, SameSite=Strict cookie with a two-hour expiry. Hosted cookies use Secure. Sessions hold at most three orders and eight items per order, subject to the cookie size limit. Cart and wishlist remain in browser storage. Reset replaces the current cookie. A copy can be replayed until expiry or secret rotation.
- The proxy allowlists storefront routes and demo operations and denies server actions. Strict same-origin CSP blocks external resources and frames. Request admission, body bounds, rate limits and direct bundled image delivery remain in force.
- The Prisma module exposes a throwing guard for bundled mode and the adapter independently refuses initialization. The shared Next.js build uses generated Prisma source for its operational routes. Source generation may fetch the pinned schema engine on a cold cache and has no database credentials. The deployment requires no database URL, connections, migrations or persistent storage.
- Process liveness is served at `/api/health`. `/api/ready` validates the profile and bundled fixtures. No scheduled database probes run in this profile.

## Separate PostgreSQL verification

`SHOP_PUBLIC_DEMO_POSTGRES_VERIFICATION=1` is accepted only with `SHOP_PUBLIC_DEMO_LOCAL_TEST=1` and a guarded disposable loopback connection. Hosted profiles reject it. The existing effective-grant and provisioning checks still apply. To exercise this path, set `SHOP_DEMO_DIRECT_DATABASE_URL` to the dedicated local `shop_public_demo` fixture and `SHOP_DEMO_TEST_PGBOUNCER` to a local PgBouncer executable, then run:

```sh
SHOP_PUBLIC_DEMO_LOCAL_TEST=1 node scripts/run-public-demo-verification.cjs --postgres
```

The verifier provisions the dedicated fixture, tests its schema and grants, and runs the same browser and quote assertions as the bundled profile. The operational PostgreSQL and SQLite profiles retain their existing adapters, schemas, migrations and release controls.

## Evidence

Use the [deployment runbook](../guides/PUBLIC_DEMO_DEPLOYMENT.md) for the database-free verification command. The runner blocks server-side outbound socket calls and fails if any are attempted. During compilation it permits only the generated Turbopack worker connection to its assigned loopback IPC port. The browser separately checks for external requests. Production-mode loopback screenshots and sampled resource measurements are in [Phase 8D.2 evidence](../evidence/phase8d2/). The measurements sample the local process tree, which can double-count shared memory and miss brief peaks. Hosted resource and cold-start verification remain gated on authorization.

The [Phase 8D.1 evidence](../evidence/phase8d1-hardening/) records the earlier PostgreSQL-backed baseline and its constrained simulations.
