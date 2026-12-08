# SHOP roadmap

Production release is on hold. Account and payment safety take precedence over V2 feature expansion.

| Priority | Milestone | Exit criteria |
| --- | --- | --- |
| P0 | Establish the versioned baseline | Obtain the original checkout or establish a user-approved baseline. Record provenance and exclude credentials, databases with private data, dependencies, and build artifacts from publication. |
| P0 | Patch the framework and restore trusted admin access | Use a currently patched compatible framework release. Confirm the resolved versions against vendor advisories. Verify staff sign-in and customer-role rejection through the shipped flow. |
| P0 | Protect order data and enforce purchase totals | Require ownership for account orders and a verified guest access mechanism. Carry an authoritative quote through checkout and order creation. Exercise competing orders for the last unit and define the outcome for any successful payment that cannot be fulfilled. |
| P1 | Prove payment and deployment readiness | Cover success, failure, pending state, retries, catalog price changes, and reconciliation with Stripe test mode. Align the PostgreSQL client, schema, migrations, and CI. Fix local seeding and prove staging restore and monitoring delivery. |
| P1 | Harden application boundaries | Validate return destinations and fulfillment transitions, serialize JSON-LD safely, and align rate limiting and secret validation with the deployment. Add critical-journey tests to CI. |
| P2 | Deliver customer operations and accessible discovery | Fix search and address management. Connect contact and transactional messages. Complete or revise promotion, review, wishlist, and tracking promises. Verify keyboard and mobile navigation. Paginate growing lists. |
| P3 | Improve operations and maintainability | Consolidate contradictory runbooks. Address build warnings, image host restrictions, loose types, and excessive list payloads. Establish performance baselines with representative data. |

After the baseline is established, the first code change should patch the framework and correct admin session issuance. See [task status](TASKS.md) and [known defects](BUGS.md).
