# SHOP project context

SHOP is a retail storefront and merchant workspace. The original MVP aimed to let customers browse products, keep a cart, pay via Stripe, and receive an order that staff can fulfill. The V2 plan added account self-service, search and filtering, saved products, reviews, promotions, order tracking, and customer operations. The current target is a reliable release of this application.

## Product requirements

- Shoppers can discover active items, understand price and availability, and place an order at the displayed total.
- Customers can view their own orders. Guests need a verified way to access private tracking information.
- Authorized staff can manage products and fulfillment. Role and resource access are enforced server-side.
- Payment fulfillment records a consistent order and inventory outcome for each successful payment, including retries and simultaneous purchases.
- Support, promotion, and confirmation text should describe actions the application can deliver.

## Current functionality

| Area | State at handoff |
| --- | --- |
| Catalog and cart | Public catalog and product routes responded in local QA. Chrome retained a cart item through reload. Cart verification used the database price. Category filtering and price sorting exist. Search and featured sorting are incomplete. |
| Accounts | Registration, login, and order history passed in Chrome. A direct form submission produced a cookie-context error. Address actions exist, while the linked address-management page is missing. Phase 5A verified stored ownership checks and browser-scoped guest tracking. |
| Payments | Stripe Elements, PaymentIntent creation, and signed webhook fulfillment exist. An isolated synthetic event created one order and reduced stock once across sequential replay. Live or test-mode gateway checkout was not verified. Coupons, inventory contention, and confirmation behavior are release blockers or follow-up work. |
| Merchant workspace | Admin sign-in uses exact identity, password verification, and the stored admin role. Protected reads and mutations check the current database role. Customers and legacy admin cookies cannot grant admin access. |
| Engagement and support | Browser-local wishlist, read-only product reviews, FAQ, and a contact page exist. Account wishlist sync, review submission and moderation, delivered contact messages, and transactional email were not found. |

## Handoff baseline

The 2026-12-08 audit found a working MVP with some V2 screens and production-hardening artifacts. No Git metadata was available, so historical revisions and working-tree changes could not be established. Phase 3 created the local Git baseline from this snapshot. Local SQLite contains demo data. PostgreSQL deployment, Stripe gateway checkout, backup recovery, and Sentry delivery still need evidence. The audit rated readiness **39/100** and recommended holding production release. Phase 4 raised the engineering estimate to **51/100** after verified framework and admin fixes and new regression coverage. Production remains on hold for pricing, inventory, and deployment evidence. See [tasks](TASKS.md) for the specific gaps.

Prior context remains in the [MVP plan](../product/PROJECT_PLAN.md), [progress summary](../archive/PROGRESS.md), [engineering report](../archive/FINAL_PROJECT_REPORT.md), [V2 roadmap](../archive/V2_PRODUCT_AUDIT.md), [V2 report](../archive/V2_PRODUCT_REPORT.md), and [go-live verification](../archive/PRODUCTION_GO_LIVE_VERIFICATION.md). Treat earlier completion claims as historical and verify them against current code and evidence.
