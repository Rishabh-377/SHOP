# SHOP roadmap

Production release is on hold. Account and payment safety take precedence over V2 feature expansion.

| Priority | Milestone | Exit criteria |
| --- | --- | --- |
| P0 · Complete | Establish the versioned baseline | The supplied folder is recorded on local `main` at `c946d0241105f9057070ec9941d57d7e4c8f0368`. Phase 4 is preserved on `fix/p0-security-hardening`. See [Phase 3 evidence](../engineering/TASKS.md#phase-3-verification). |
| P0 · Complete | Patch the framework and restore trusted admin access | Next.js maintenance backport, exact admin identity checks, versioned admin sessions, and protected reads and mutations. See [Phase 4 evidence](../engineering/TASKS.md#phase-4-framework-and-authentication). |
| P0 · Complete | Protect order data | Account access uses stored owner IDs. Guest access uses a scoped checkout-browser credential. |
| P0 · Complete | Enforce purchase totals and stock commitments | The checkout snapshot and stock reservation paths passed isolated SQLite, browser, and PostgreSQL verification. Stripe test-mode evidence remains a release gate. |
| P0 · Complete | Patch dependency advisories and move to supported Node | Phase 5D produced clean production and full npm audits, verified regression suites on Node 24 LTS, and configured fixture-only CI. See the [audit ledger](../engineering/TASKS.md#phase-5d-dependency-security). |
| P1 | Prove payment and deployment readiness | Cover success, failure, pending state, retries, catalog price changes, and reconciliation with Stripe test mode. Align the PostgreSQL client, schema, migrations, and CI. Fix local seeding and prove staging restore and monitoring delivery. |
| P1 | Harden application boundaries | Validate return destinations and fulfillment transitions, serialize JSON-LD safely, and align rate limiting and secret validation with the deployment. Add critical-journey tests to CI. |
| P2 | Deliver customer operations and accessible discovery | Fix search and address management. Connect contact and transactional messages. Complete or revise promotion, review, wishlist, and tracking promises. Verify keyboard and mobile navigation. Paginate growing lists. |
| P3 | Improve operations and maintainability | Consolidate contradictory runbooks. Address build warnings, image host restrictions, loose types, and excessive list payloads. Establish performance baselines with representative data. |

Phase 5D clears the dependency audit blocker for the reviewed lockfile. Production remains on hold. See [task status](../engineering/TASKS.md) and [known defects](../engineering/BUGS.md).

### Phase 5A handoff

Order privacy is enforced through database ownership and scoped guest tracking. Phase 5B owns authoritative coupon pricing, stock contention, paid-order reconciliation, and the broader payment confirmation flow. Build a verified legacy-order recovery workflow before offering self-service recovery.

### Phase 5B handoff

Authoritative quote review, coupon reservation, immutable payment snapshots, and reconciliation are implemented and covered locally. Phase 5C covers expiring inventory reservations during checkout, contention and release rules, paid-stock exceptions and recovery, and concurrent PostgreSQL verification. A coupon expiry sweep requires verified cancellation before returning capacity. Real Stripe test-mode verification remains open.

### Phase 5C handoff

Inventory allocation, capture, and payment-confirmed release are implemented. Production still requires Stripe test-mode evidence, an approved cleanup scheduler and monitoring, and a staff procedure for resolving paid exceptions and refunds.

### Phase 5D handoff

Phase 5E should focus on disposable staging, Stripe test-mode purchase and provider retries, reservation expiry scheduling and exception alert delivery, and operator rehearsal of paid exceptions and refunds. Keep registration mailbox verification, distributed rate limiting, and legacy guest-order recovery as release gates. Review Next.js 15 maintenance, ESLint support, and each scoped dependency override by 2027-01-15.

### Phase 5E handoff

Local PostgreSQL staging and cleanup verification are available through the [payment runbook](../guides/STAGING_PAYMENTS.md). Stripe sandbox purchases and refunds, registered-endpoint retries, monitored cleanup scheduling, and external alert delivery require configured test accounts and approved destinations.

The subsequent customer account security phase should add mailbox verification and password recovery with hashed, expiring, single-use purpose-bound tokens, neutral responses and throttled delivery. Password resets must revoke existing sessions. Add shared atomic rate limiting with deployment-trusted client identity for authentication, recovery, checkout, coupon validation, and guest checks. Ship customer-scoped profile and address mutations with reauthentication for sensitive identity changes. Preserve account and guest ownership checks. For legacy guest orders require verified possession of a strong order-linked credential or audited staff review using independent proof. Email equality or a predictable order number must never confer ownership.

### Phase 5E.1 handoff

The repaired development site and isolated commercial demo can run without payment credentials. The demo includes private account and merchant workflows with synthetic data, and the admin listing, stock, category and coupon tools are available. Use [the demo guide](../guides/DEMO_GUIDE.md) for local startup and presentation. Resume real Stripe verification after confirmed credential rotation, then schedule the account-security and recovery work described above. Production deployment remains on hold.

### Phase 5F handoff

Customer identity and recovery now have purpose-bound challenges, database-backed throttles, session revocation and private synthetic mail verification. Before production, verify the hosted email adapter and trusted ingress configuration with synthetic accounts. Real Stripe verification still requires rotated sandbox credentials. A later phase can add audited staff review for legacy guest orders once an accepted independent proof and retention policy exist. Suggested Phase 6 scope covers refunds and reconciliation, fulfillment operations, alerting and staging recovery rehearsals.

### Phase 6 handoff

Verify real Stripe sandbox checkout and refunds after credential rotation. Before production, approve the return policy, staff roles and the private scheduler and alert destination. A later milestone can implement shipping-provider integrations, broader merchant permission tiers, financial exports and dispute handling after the existing staged workflows have been rehearsed.

### Phase 7 handoff

Staff roles, analytics and CSV, catalog imports and stock movements, the customer directory, and merchant settings and activity have separate checkpoints on the Phase 7 branch. See [task status](../engineering/TASKS.md#phase-7-merchant-management) for verification. Keep production blocked pending rotated Stripe checkout and refund evidence, privileged MFA, approved mail delivery and operational monitoring. For Phase 8 planning, prioritize those release gates and rehearsals before opening new commerce scope.

### Phase 7.3 handoff

Move to the supported Next.js 16 and ESLint 10 releases after owner review and passing hosted CI. Compare repeat production timings before rollout and continue tracking Sentry 11 and the paired Stripe browser SDK upgrade separately. Real Stripe sandbox verification with rotated credentials remains a production release gate.

### Phase 8A handoff

Privileged MFA, recovery and server-side staff session controls are implemented on the Phase 8A branch. Owner activation, key custody and the recovery ceremony form the rollout gate. [Phase 8A verification](../engineering/TASKS.md#phase-8a-privileged-authentication)

### Phase 8B review

The INR preview, domestic quotes, tax configuration and financial document rehearsal are documented in [Indian commerce](../engineering/INDIAN_COMMERCE.md). Merchant tax review, compliance sign-off and a separately approved payment provider are release gates.

## Phase 8C review checkpoint

Review localhost INR checkout, Razorpay evidence, stock release and refunds. Real provider rehearsal and operational approval remain release gates. See [payment architecture](../engineering/PAYMENT_ARCHITECTURE.md).

## Phase 8D storefront review

The editorial storefront and protected merchant studio are in independent review. Acceptance includes responsive and reduced-motion visual review, regression evidence, approval of merchant content and completion of payment and production release gates. See the [verification ledger](../engineering/TASKS.md#phase-8d-white-label-storefront).

## Phase 8D.1 — Public interactive demo

Prepare the free-tier deployment profile, isolated simulations and operator runbook. Independent review and explicit owner authorization remain required for deployment. See the [deployment guide](../guides/PUBLIC_DEMO_DEPLOYMENT.md).

## Phase 8D.2 — Deployed database-free public demo

The reviewed bundled synthetic build is [live on Render Free](https://shop-ecommerce-jis3.onrender.com). Its hosted smoke checks passed; extended acceptance remains tracked in [Issue #39](https://github.com/Rishabh-377/SHOP/issues/39). Production commerce and live payments remain on hold.

## Phase 8E — Merchant onboarding and guided setup

Proposed next scope: audit and improve the protected existing-store onboarding journey, reuse merchant configuration and branding controls, show resumable setup progress and preserve role/MFA, payment and data boundaries. See [Issue #42](https://github.com/Rishabh-377/SHOP/issues/42) for acceptance criteria. Implementation and independent review remain pending; no multi-tenant migration or live payments are authorized by this plan.
