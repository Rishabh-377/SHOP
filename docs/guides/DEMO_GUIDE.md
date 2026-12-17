# SHOP commercial demo

Use Node 24 from `.nvmrc`. From the SHOP checkout:

```sh
npm ci --ignore-scripts
npm_config_build_from_source=true npm rebuild better-sqlite3 --foreground-scripts
npm run prisma:generate
npm run demo
```

Open the storefront at [127.0.0.1:3100](http://127.0.0.1:3100/) or the merchant dashboard at [127.0.0.1:3100/admin](http://127.0.0.1:3100/admin). The launcher stays in the foreground. Stop it with Control-C. Run the same command again to refresh access to the existing fixture. Fixture creation is idempotent and retains edits made during a presentation. The database is `prisma/commercial-demo.db` and contains synthetic data only. Leave the development database separate.

The credential file `~/.local/share/shop-demo/commercial-demo.json` is owner-only. The file contains the demo administrator and six fictional customers. Returning, frequent, pending, and access-check customers have distinct order histories. Regular development uses `npm run dev` on port 3000 and the separate rotated administrator file `~/.local/share/shop-demo/development-admin.json`.

## Presentation flow

Browse categories, search for the kettle, add it to the cart, and apply `DEMO5` to review a server-calculated quote. Open the dashboard, filter stock, create a coupon, and inspect the example orders. Sign in as the returning demo customer to visit private order history. Demo records use the `DEMO-` order reference prefix and have no Stripe PaymentIntent. Sample paid values are labeled in the dashboard. Checkout and Stripe recovery controls are disabled in both local launchers. No Stripe key or CLI is required.

The starter catalog has 56 products in eight categories. The hero and eight product photos are original generated assets. Other products display a clearly labeled neutral placeholder. Three known mismatched legacy catalog photos use the placeholder in customer views while preserving the underlying development records.

## Development database and branding

`npm run db:check` inspects the fixed development SQLite file. If startup reports missing checkout migrations, stop the development server and run `npm run db:upgrade`. That command creates and verifies an owner-only backup in a private temporary directory before applying the checked-in additive SQLite SQL. It rejects partial migrations. The original repair and credential rotation also have verified owner-only archival copies in `~/.local/share/shop-demo/backups/`. Store later backups securely if you need long-term retention.

Set `NEXT_PUBLIC_SHOP_NAME`, `NEXT_PUBLIC_SHOP_HEADLINE`, and `NEXT_PUBLIC_SHOP_SUPPORT_EMAIL` in local or deployment configuration to customize the brand. The public brand defaults live in `src/lib/store-brand.ts` and storefront typography and filter styling live in `src/app/globals.css`. Use the brand name for the initial logo mark or replace the mark in the navigation for an assigned client. Keep Stripe pricing in USD and review delivery, contact, and return policies before enabling a deployment.

Real Stripe verification still requires rotated sandbox credentials. Refund accounting, monitoring delivery, identity verification and recovery, distributed rate limiting, and legacy guest-order recovery remain release gates.

## Customer identity in local demo

Start the dev storefront with `npm run dev` on port 3000 or the commercial demo with `npm run demo` on port 3100. Both launchers print the directory for private synthetic mail capture. Register with an `@example.test` address. Open the newest verification message privately, follow its link, then sign in. Use Account → Security to change a password, request a new email address or sign out everywhere. Forgot password sends a recovery message to the same private directory. Keep captured messages private because their links are active. The capture transport accepts synthetic recipients only. Existing demo accounts retain their current credentials and require mailbox verification before changing email.

## Phase 6 merchant workflows

`npm run demo` now builds into `.next-demo` and serves the production-mode bundle on loopback. The first startup includes compilation. The development launcher keeps hot reload in `.next`. Stop either launcher with Ctrl+C in its own terminal before starting a second copy. Check active localhost listeners with `lsof -nP -iTCP:3000 -iTCP:3100 -sTCP:LISTEN`.

Use a customer with a delivered sample order and select items in its private order detail. In Admin → Returns review the request, await return, record receipt, inspect the units and approve eligible restocking explicitly. Admin → Refunds shows pending and confirmed synthetic entries. From an order's Refunds link, record a demo refund, then sign in as a different owner or finance staff member to confirm it in the isolated ledger. No Stripe configuration or payment movement is involved. Admin → Orders records manual tracking. Admin → Reconciliation shows a sample exception that can be acknowledged. The seeded administrator and customer credentials remain in the existing protected file.

For a repeatable memory spot check on macOS, request the storefront once and record the listening process with `ps -p PID -o rss=` in KiB. This phase's 16 GiB Apple Silicon host measured 1,452,544 KiB (development) and 1,451,136 KiB (old demo) before the launch change. After the change, the started sites measured 2,555,424 KiB (development) and 237,200 KiB (production-mode demo). These are per-process samples after warm storefront requests, measured at different process ages. Development grew in this sample. Demo serving RSS fell about 84%, and combined listening-process RSS fell about 4%. Build peak, other processes, and total machine memory were outside this measurement.

## Phase 7 staff demo

The existing owner stays in `commercial-demo.json`. The demo provisions Catalog, Fulfillment, Support, Finance and Analyst synthetic accounts in the separate owner-only `~/.local/share/shop-demo/commercial-demo-staff.json` file. Use the Staff screen as Owner to provision a new role with a temporary password. The new account must change it before merchant access. Owner approval of staff changes requires re-entering the current password. Existing sample credentials and edits are retained on reseed.

## Phase 7 merchant walkthrough

- Open Analytics, choose a reporting period, then download a CSV. Captured amounts and successful refunds remain separate by currency. Demo amounts are synthetic.
- Open Inventory to review low and out-of-stock listings and the movement ledger. Initial balances describe the stock visible when the ledger was introduced. To adjust on-hand quantity, open Products. Stock already reserved stays held.
- Open Customers and compare the no-purchase, returning, frequent and recent-return segments. Open Morgan Hayes for five captured synthetic purchases. Historical guest orders remain outside customer accounts.
- Sign in as the demo Analyst to view analytics and verify that the customer directory and configuration are restricted.
- As Owner, open Settings to change the demo's public name, homepage text, support information, stock fallback or reporting offset. Open Activity to inspect the audited change. Leave any existing demo credentials and editable sample records intact.

## Next.js 16 launchers

`npm run dev` still uses `prisma/dev.db` and Next writes its development output to `.next/dev`. `npm run demo` still uses `prisma/commercial-demo.db` and builds then starts a production-mode site from `.next-demo` on port 3100. Both generate a SQLite client and use loopback fixture settings. For PostgreSQL staging use the separate fixture checkout in [the staging guide](STAGING_PAYMENTS.md#local-fixture-setup).

## Demo staff authenticators

The local demo launcher stores a unique fixture MFA key ring alongside the existing owner-only credentials. It writes a separate protected file with expiring activation codes for unpaired synthetic staff. Use the reported file and the matching fixture password to enroll. Later logins require the authenticator. The demo keeps existing enrolled factors between runs.

## Indian commerce demo

Run `npm run demo:india` and open `http://127.0.0.1:3101`. This uses `prisma/india-demo.db`, independent of the USD demo and development files. It creates owner-only `india-demo.json`, `india-demo-staff.json`, `india-demo-mfa.json` and time-limited activation files under `~/.local/share/shop-demo`. Do not share those files. Use a synthetic shopper, add an Indian address for Mumbai (400001) or Bengaluru (560001), and select it in checkout. The INR order reserves and captures stock in the demo without a payment provider. Staff follow the normal MFA and fulfillment steps and can open the dispatch document under Analytics. The customer can print their own document. For synthetic return credit notes, use a qualifying zero-freight order with a dispatch tax invoice, an inspected return and an exactly matching, independently approved settled refund.

A freshly created demo also contains delivered Maharashtra and Karnataka sample orders, their sample invoices, and a Mumbai return with an eligible sample credit note. Existing demo databases are preserved. Catalog HSN data, rates, registration identity, invoices, and refunds in this profile are synthetic. The previous USD example orders remain readable. See [Indian commerce](../engineering/INDIAN_COMMERCE.md).

## Razorpay sandbox

The [Razorpay sandbox](RAZORPAY_SETUP.md) uses a separate disposable project. The existing demo commands keep their synthetic checkout workflows.

## White-label storefront rehearsal

From the [merchant studio](http://127.0.0.1:3100/admin/settings/branding), save an unpublished change and inspect the desktop, mobile and reduced-motion previews. Confirm the public demo remains unchanged until you publish with fresh MFA. Export, import and restore a revision using the [merchant setup guide](MERCHANT_SETUP.md). Each demo database contains its own synthetic branding and asset history. Keep screenshots and recordings clear of sign-in fields, enrollment keys and recovery codes.
