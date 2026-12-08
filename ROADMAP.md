# SHOP roadmap

Production release is on hold. Account and payment safety take precedence over V2 feature expansion.

| Priority | Milestone | Exit criteria |
| --- | --- | --- |
| P0 · Complete | Establish the versioned baseline | The supplied folder is recorded on local `main` at `c946d0241105f9057070ec9941d57d7e4c8f0368`. The working branch is `fix/p0-security-hardening`. See [Phase 3 evidence](TASKS.md#phase-3-verification). |
| P0 · Complete | Patch the framework and restore trusted admin access | Next.js maintenance backport, exact admin identity checks, versioned admin sessions, and protected reads and mutations. See [Phase 4 evidence](TASKS.md#phase-4-framework-and-authentication). |
| P0 | Protect order data and enforce purchase totals | Require ownership for account orders and a verified guest access mechanism. Carry an authoritative quote through checkout and order creation. Exercise competing orders for the last unit and define the outcome for any successful payment that cannot be fulfilled. |
| P1 | Prove payment and deployment readiness | Cover success, failure, pending state, retries, catalog price changes, and reconciliation with Stripe test mode. Align the PostgreSQL client, schema, migrations, and CI. Fix local seeding and prove staging restore and monitoring delivery. |
| P1 | Harden application boundaries | Validate return destinations and fulfillment transitions, serialize JSON-LD safely, and align rate limiting and secret validation with the deployment. Add critical-journey tests to CI. |
| P2 | Deliver customer operations and accessible discovery | Fix search and address management. Connect contact and transactional messages. Complete or revise promotion, review, wishlist, and tracking promises. Verify keyboard and mobile navigation. Paginate growing lists. |
| P3 | Improve operations and maintainability | Consolidate contradictory runbooks. Address build warnings, image host restrictions, loose types, and excessive list payloads. Establish performance baselines with representative data. |

Phase 5 should enforce order ownership and verified guest access, then address purchase pricing and stock integrity. Production remains on hold. See [task status](TASKS.md) and [known defects](BUGS.md).
