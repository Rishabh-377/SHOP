# SHOP commercial demo

Use Node 24 from `.nvmrc`. From the SHOP checkout:

```sh
npm ci --ignore-scripts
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
