# SHOP roadmap

Production release is on hold. Account and payment safety take precedence over V2 feature expansion.

| Priority | Milestone | Exit criteria |
| --- | --- | --- |
| P0 · Complete | Establish the versioned baseline | The supplied folder is recorded on local `main` at `c946d0241105f9057070ec9941d57d7e4c8f0368`. Phase 4 is preserved on `fix/p0-security-hardening`. See [Phase 3 evidence](TASKS.md#phase-3-verification). |
| P0 · Complete | Patch the framework and restore trusted admin access | Next.js maintenance backport, exact admin identity checks, versioned admin sessions, and protected reads and mutations. See [Phase 4 evidence](TASKS.md#phase-4-framework-and-authentication). |
| P0 · Complete | Protect order data | Account access uses stored owner IDs. Guest access uses a scoped checkout-browser credential. |
| P0 | Enforce purchase totals and stock commitments | Carry an authoritative quote through checkout and order creation. Exercise competing orders for the last unit and define the outcome for any successful payment that cannot be fulfilled. |
| P1 | Prove payment and deployment readiness | Cover success, failure, pending state, retries, catalog price changes, and reconciliation with Stripe test mode. Align the PostgreSQL client, schema, migrations, and CI. Fix local seeding and prove staging restore and monitoring delivery. |
| P1 | Harden application boundaries | Validate return destinations and fulfillment transitions, serialize JSON-LD safely, and align rate limiting and secret validation with the deployment. Add critical-journey tests to CI. |
| P2 | Deliver customer operations and accessible discovery | Fix search and address management. Connect contact and transactional messages. Complete or revise promotion, review, wishlist, and tracking promises. Verify keyboard and mobile navigation. Paginate growing lists. |
| P3 | Improve operations and maintainability | Consolidate contradictory runbooks. Address build warnings, image host restrictions, loose types, and excessive list payloads. Establish performance baselines with representative data. |

Phase 5B focuses on purchase pricing and stock integrity. Production remains on hold. See [task status](TASKS.md) and [known defects](BUGS.md).

### Phase 5A handoff

Order privacy is enforced through database ownership and scoped guest tracking. Phase 5B owns authoritative coupon pricing, stock contention, paid-order reconciliation, and the broader payment confirmation flow. Build a verified legacy-order recovery workflow before offering self-service recovery.

### Phase 5B handoff

Authoritative quote review, coupon reservation, immutable payment snapshots, and reconciliation are implemented and covered locally. Phase 5C covers expiring inventory reservations during checkout, contention and release rules, paid-stock exceptions and recovery, and concurrent PostgreSQL verification. A coupon expiry sweep requires verified cancellation before returning capacity. Real Stripe test-mode verification remains open.

### Phase 5C handoff

Inventory allocation, capture, and payment-confirmed release are implemented. Production still requires Stripe test-mode evidence, an approved cleanup scheduler and monitoring, and a staff procedure for resolving paid exceptions and refunds.
