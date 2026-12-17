# SHOP bug register

Baseline from the 2026-12-08 audit and the preceding isolated production-mode QA run. Entries without a resolution note remain open. **Observed** means the result occurred during local QA. **Source-confirmed** means the defect is visible in the implementation and its end-to-end behavior has yet to be exercised. Use synthetic data and disposable environments for checks.

### SHOP-001 — Fresh setup cannot run the seed command

**P1 · Observed.** On the isolated checkout, run `npm run seed`. It exits with `tsx: command not found`. The package script invokes a tool missing from the manifest. A fresh environment should be able to run the seed command using installed dependencies. Do not retry a working seed against a database containing user data. [Package scripts](../../package.json) · [Seed](../../prisma/seed.ts)

### SHOP-002 — Admin sign-in does not reach the merchant workspace

**P0 · Observed.** In a local production build with a copied seeded database and an explicit test admin passphrase, submit the admin login form as the intended staff identity. The observed browser session stayed on the login route. Expected behavior is a redirect into the authenticated workspace. Root cause remains open. [Login form](../../src/app/admin/login/page.tsx) · [Admin actions](../../src/app/admin/actions.ts)

**Phase 4 verified.** The production Chrome test passed login from a protected URL, dashboard and order access, product archive, logout, and denial after logout. Phase 4 reproduced an origin change on the protected-route middleware redirect and moved the redirect to server page guards. The older direct-login failure did not reproduce on a replay of the saved build.

### SHOP-003 — Admin session issuance does not enforce the stored role

**P0 · Source-confirmed.** Inspect the admin identity lookup, checks before session issuance, and signing helper. Role enforcement belongs before token creation. A regression check for the fix should verify that staff receive an admin session and ordinary customer identities are denied. [Admin actions](../../src/app/admin/actions.ts) · [Auth helpers](../../src/lib/auth.ts)

**Fixed in Phase 4.** Admin login verifies the exact normalized identity and stored role. The dedicated versioned session and server-side authorization checks reject customer, legacy, expired, invalid, deleted-user, and revoked-role access.

### SHOP-004 — Tracking and account history lack reliable ownership checks

**P0 · Observed for tracking, source-confirmed for history.** The prior local run opened the tracking page for its synthetic order without a session. The handler renders private details and lacks an ownership check. Account history also accepts email equality while registration does not verify mailbox ownership. Verify the fix with synthetic orders and separate test identities. An authorized owner or verified guest should see the order, and unrelated visitors should receive no private details. Affected files include `src/app/orders/[id]/page.tsx`, the [account page](../../src/app/account/page.tsx), [account history](../../src/app/account/orders/page.tsx), and [registration action](../../src/app/actions/customer.ts).

### SHOP-005 — A cart coupon does not reach the PaymentIntent

**P0 · Source-confirmed.** In isolated test mode, apply an eligible test coupon and compare the cart display with the checkout request and its authoritative total before confirming payment. Checkout does not receive the coupon and calculates the full merchandise price. A valid discount should appear consistently in the quote, payment, and order. [Cart drawer](../../src/components/CartDrawer.tsx) · [Checkout UI](../../src/app/checkout/page.tsx) · [Checkout API](../../src/app/api/checkout/route.ts)

### SHOP-006 — Stock can fall below zero during paid fulfillment

**P0 · Source-confirmed.** Review the webhook stock path for two legitimate orders competing for one unit. The low-stock branch logs a warning and proceeds with an unconditional decrement. Cover the last-unit case with an isolated concurrency regression test when implementing the fix. The test should assert that stock remains nonnegative and that every payment has a defined outcome. [Stripe webhook](../../src/app/api/webhooks/stripe/route.ts)

### SHOP-007 — Checkout return shows confirmation before verifying payment

**P1 · Source-confirmed.** Using a disposable browser profile, add a test product and open `/checkout/success` directly with no payment. Check whether the page shows confirmation and empties the cart. The current page clears the cart on mount and treats the absence of a redirect status as success. Preserve the cart and show the real payment/order state until success is confirmed. [Checkout return page](../../src/app/checkout/success/page.tsx)

### SHOP-008 — Search returns the first products rather than matches

**P2 · Source-confirmed.** Search for a string absent from all demo product titles. The modal sends the query, the handler returns the unfiltered active list, and the modal displays up to five items. An unmatched query should show the empty-results state. [Search modal](../../src/components/SearchModal.tsx) · [Catalog API](../../src/app/api/products/route.ts)

### SHOP-009 — Manage addresses points to a missing page

**P2 · Source-confirmed.** Sign in as a synthetic customer and follow **Manage addresses**. The link targets `/account/addresses`, which is absent from the route tree. Address mutations already exist. [Account page](../../src/app/account/page.tsx) · [Customer actions](../../src/app/actions/customer.ts)

### SHOP-010 — Contact form acknowledges a message without dispatching it

**P2 · Source-confirmed.** Submit synthetic details on the local contact page and inspect network activity. The handler updates local state without calling a service. Confirmation should depend on an accepted support request. [Contact page](../../src/app/contact/page.tsx)

### SHOP-011 — Installed Next.js release is affected by security advisories

**P0 · Version verified.** Compare the installed and locked Next.js version, 15.1.7 at handoff, against the vendor's affected versions for App Router deployments. Version comparison is sufficient for this check. Verify the selected replacement against current advisories and use penetration testing only under its own authorized scope. [Manifest](../../package.json) · [Lockfile](../../package-lock.json) · [Vendor advisory](https://nextjs.org/blog/CVE-2025-66478)

**Fixed for the framework in Phase 4.** Installed Next.js 15.5.29 and React/React DOM 19.2.9. The final scan found no Next.js or React findings. See [remaining toolchain advisories](TASKS.md#dependency-evidence).

### SHOP-012 — Fulfillment uses current product prices for paid line items

**P1 · Source-confirmed.** Compare the checkout quote with the webhook's line-price lookup. If a catalog price changes before fulfillment, the webhook combines current-price lines with the original PaymentIntent total. Verify the fix against a synthetic purchase with an intervening catalog price edit. [Checkout pricing](../../src/app/api/checkout/route.ts) · [Order creation](../../src/app/api/webhooks/stripe/route.ts)

### SHOP-013 — Direct customer form submission hit a cookie-context error

**P1 · Observed under direct HTTP testing.** In the prior run, a direct form post using rendered server-action form fields hit a cookie request-context error. The normal Chrome registration and login journey passed. Recheck the supported no-JavaScript form path in a disposable environment before attributing the failure to a browser-facing defect. [Customer actions](../../src/app/actions/customer.ts) · [Cookie helpers](../../src/lib/auth.ts)

**Phase 4 follow-up.** A native Chromium registration and logout passed with JavaScript disabled. The earlier hand-constructed HTTP form error remains historical and separate from the admin authentication defect.

**SHOP-004 Phase 5A resolution.** Tracking now denies unknown and unauthorized references at the query boundary. Account history requires the owner ID. New guest checkout uses a browser-only scoped credential. Older unowned orders are intentionally inaccessible through customer tracking. Applicable files are `src/lib/order-access.ts`, `src/app/orders/[id]/page.tsx`, both account pages, the checkout route, and the webhook.

## Phase 5B verification

- **SHOP-005** is resolved locally. Apply a synthetic coupon on checkout and verify the updated quote before payment. The checkout integration tests assert that a server snapshot precedes Stripe setup and that competing redemptions cannot reserve the same last slot in isolated SQLite.
- **SHOP-007** is resolved locally. An informational return with a synthetic success parameter leaves the cart intact without an authorized paid database record.
- **SHOP-012** is resolved locally. The reconciliation suite verifies paid line items use the saved price after a catalog price change.
- **SHOP-006** has a defensive fulfillment guard. If payment succeeds after stock becomes unavailable, the transaction rolls back and records a reconciliation exception. Inventory reservation, competing payment recovery, and PostgreSQL concurrency remain open.

## Phase 5C inventory verification

**SHOP-006.** Phase 5B allowed two synthetic shoppers to receive payment intents while both observed one available unit. Its webhook guard protected the counter but could leave a captured payment requiring recovery. Phase 5C debits availability before Stripe can create an intent. The concurrency regression runs the checkout route and a PostgreSQL barrier test with independent connections. Released holds never re-enter fulfillment automatically. [Checkout](../../src/app/api/checkout/route.ts) · [Reservation writes](../../src/lib/stock-reservations.ts) · [Integration tests](../../src/lib/payment-reconciliation.test.ts)

## Phase 5D dependency verification

- **Resolved for the reviewed lockfile · High and critical npm transitive findings.** Phase 5C's graph had 23 affected package nodes including five high and one critical. Four high nodes were production-classified. Phase 5D resolved all npm findings. [Advisory ledger and reachability](TASKS.md#phase-5d-dependency-security)
- **Resolved · Unsupported CI runtime.** `.github/workflows/ci.yml`, `.nvmrc`, and `package.json` now use supported Node 24 LTS. The same pinned patch passed local regression.
- **Resolved in Phase 7.3 · Lint lifecycle.** SHOP now runs ESLint 10 directly through a flat configuration and uses the Next.js 16 Core Web Vitals plugin. Verify with `npm run lint` after a locked install. [ESLint support](https://eslint.org/version-support/)

## Phase 5E operational and account gaps

- **Open · High · Gateway verification.** `src/components/CheckoutPaymentForm.tsx` and `src/app/api/webhooks/stripe/route.ts`. Start the sandbox launcher and follow the signed-in and guest checklists. Actual Stripe purchase, retry, 3DS and refund receipts are awaiting sandbox access.
- **Open · High · Refund and reconciliation disposition.** `src/app/admin/orders/page.tsx`, `src/app/admin/actions.ts`, and `src/lib/payment-reconciliation.ts`. Staff can check expired holds, verify a linked PaymentIntent, and inspect exceptions. There is no refund handler or durable acknowledgment of reconciliation disposition. The [staff procedure](../guides/STAGING_PAYMENTS.md#staff-exceptions-and-sandbox-refund-rehearsal) covers the test-only rehearsal.
- **Open · High · Customer recovery and mailbox ownership.** `src/app/actions/customer.ts` creates accounts without mailbox verification. The app has no reset route. `src/lib/rateLimit.ts` uses a process-local map. No legacy self-service guest recovery exists. Preserve the existing one-order guest browser credential and defer any historical ownership claim to an independently verified flow.
- **Open · Medium · Customer address management.** `src/app/account/page.tsx` reads saved addresses for the current customer and links to `/account/addresses`. The route and address mutation UI are missing. `src/app/actions/customer.ts` already has owner-scoped add and delete actions. Profile display is present and editing is missing.
- **Open · Medium · Legacy generic logs.** `src/lib/logger.ts` can include raw error messages from older callers. `src/lib/monitoring.ts` has an unused synthetic connectivity helper and accepts arbitrary extra context. Audit those paths before exporting whole-app logs. The new payment and cleanup signals use a narrow, tested field set.

## Phase 5E.1 verified repairs

| ID | Priority | Affected workflow | Repair and verification |
| --- | --- | --- | --- |
| DEMO-01 | P0 | Legacy development SQLite lacked checkout tables and `products.reserved_count`, so `/admin` failed after login | Additive upgrade and verified backup through `scripts/dev-database.cjs`. Original rows and stocks compared equal after migration. Rotated administrator successfully opened the repaired dashboard in Chrome. |
| DEMO-02 | P1 | Search overlay requested a search query that the public product API ignored | `src/app/api/products/route.ts` filters active catalogue records and bounds search results. Added a browser regression for catalog and endpoint search. |
| DEMO-03 | P1 | Contact form displayed a success state without delivering a message | `src/app/contact/page.tsx` exposes only an explicitly configured support email. |
| DEMO-04 | P1 | Account address link had no route | Added an authorized page and owner-scoped controls. Default-address writes now run in one transaction. |
| DEMO-05 | P1 | Admin coupon view implied editing but had no controls | Added validated admin actions and forms, preserving current usage and rejecting limits below existing reservations. |
| DEMO-06 | P2 | Mismatched images and unverified shipping, review, and support claims | Serve a labeled neutral fallback for known mismatches. Product rating uses stored reviews. Removed unsupported claims and fake support submission. |

## Phase 5F identity and recovery

- Resolved the browser-only wishlist mismatch. Signed-in customers now read and write their own database-backed list and see the active-item count in their account.
- Resolved process-local rate-limit counters at authentication, recovery, checkout and coupon boundaries. Independent PostgreSQL connections share the same counters. Hosted ingress verification remains open.
- Native customer sign-out in Chrome requires an origin-preserving referrer policy for the Next.js form submission. Private pages retain origin-only referrers and no-store responses. Identity link codes stay in the URL fragment until captured by the form.
- Historical guest orders without independent proof cannot be claimed. The current recovery form transfers scoped guest access from a browser already authorized for the order.

## Phase 6 payment and merchant operations

- The Stripe webhook previously accepted refund events without financial persistence. It now reconciles provider refund objects against the linked captured charge and records exceptions for mismatches.
- The order queue previously loaded unbounded order and product records and allowed status changes without shipment tracking. It now uses bounded pages and records transitions and private staff notes.
- Running dev and the old demo together started two development compilers. The demo now builds separately and serves its production-mode bundle. See the measured limitations in the [demo guide](../guides/DEMO_GUIDE.md).

### SHOP-014 — Dynamic layout could hide native customer authentication forms

**Resolved in Phase 7.** The asynchronous branding layout could leave the registration fallback visible in Chromium with JavaScript disabled. Reproduce by opening `/register` and `/login` in a production-mode Chrome profile with JavaScript off. Registration now renders the native form without a Suspense wrapper and login gets the validated destination from the server page. The existing browser journey verifies account creation, sign-in and sign-out. [Registration](../../src/app/register/page.tsx) · [Login](../../src/app/login/page.tsx) · [Regression](../../tests/auth.e2e.ts)

### SHOP-015 — Merchant directory overstated captured sales

**Resolved in Phase 7.** The old directory loaded complete order and address records and counted every locally marked paid order as spend. Reproduce in an isolated fixture using a customer order marked paid without matching checkout capture evidence and a separate guest order with the same email. The directory shows verified captures grouped by currency, excludes guest matches and uses a minimal customer projection. [Customer directory](../../src/lib/merchant-customers.ts) · [Regression](../../src/lib/commerce.integration.test.ts)

### SHOP-016 — Catalog image configuration permitted arbitrary HTTPS hosts

**Resolved in Phase 7 for merchant catalog configuration and existing image rendering.** The previous product validator and Next image optimizer accepted arbitrary HTTPS hosts. Product edits now accept local asset paths and the existing Unsplash image hostname. Unsupported legacy references remain in storage and display a neutral placeholder. [Catalog image validation](../../src/lib/catalog-images.ts) · [Next configuration](../../next.config.mjs)

## Phase 8D final acceptance

**Issue #36 — locally corrected, awaiting independent review.** Opening search or cart inside or below the featured showcase previously tore down its measured height and scroll trigger. The motion scene now keeps the showcase mounted across overlay changes. Reproduce on the former head by scrolling into the showcase, opening either overlay, and comparing section height and scroll position. The browser regression now checks both positions and both overlays.

The product review summary previously displayed five stars for zero reviews and described all reviews as verified. The summary now uses the recorded average and marks verified owners individually. Rendering tests cover empty and mixed-verification reviews.

Legacy demo artwork lacked documented provenance. The current files and visual evidence use original reproducible illustrations. Earlier versions remain in Git history and must not be reused for public distribution.
