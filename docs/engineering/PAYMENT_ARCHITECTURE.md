# Payment architecture

| Profile | Checkout | Financial evidence |
| --- | --- | --- |
| Stripe | USD PaymentIntent | Existing USD capture and refund ledger |
| Razorpay sandbox | INR Standard Checkout | Dedicated account, TEST mode, verified INR capture |
| Commercial and Indian demos | Synthetic orders | Explicit demo records |

## Checkout and verification

SHOP recalculates the quote, shipping, GST and coupon on the server in integer minor units. A serializable transaction writes the immutable snapshot and holds stock and coupon capacity. The TEST checkout uses its own SHOP reference and separate provider order and payment IDs. A compare-and-set records CREATING before the order POST. An uncertain result opens a case and prevents repeating that POST. Staff can recover the association by verifying the provider order, receipt and metadata under fresh MFA.

The server uses Node 24 fetch, Basic authentication, strict response schemas, a fixed API origin and bounded requests. The checkout CSP permits the provider origins on the sandbox checkout page. The same-origin browser confirmation requires checkout ownership and compares the HMAC using the stored order ID. An authenticated provider fetch verifies the payment association, currency, exact amount and full capture. A single transaction claims the checkout, creates the owned order and its lines, captures inventory, preserves original GST and records an audit event. [Standard Checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) · [Orders API](https://razorpay.com/docs/api/orders/create/) · [Payments API](https://razorpay.com/docs/api/payments/)

SHOP verifies raw webhook bytes before parsing. A distinct secret, account scoping, event ID deduplication and a payload digest protect the intake. The worker fetches current payment or refund evidence and retries bounded failures. Linked orders are polled for recovery after browser closure or process restart. The last result, next check, error count and lease are persisted. After 24 hours the cadence slows to six hours. After seven days or eight consecutive failures, the worker opens a merchant review case. Stale or duplicate events cannot reverse a capture. [Webhook verification](https://razorpay.com/docs/webhooks/validate-test/)

## Expiry, refund and reporting

The profile requires verified auto-capture configuration. Authorization leaves the hold open. At the local cutoff, SHOP records an expiry and releases stock and coupon capacity atomically. A late verified capture enters reconciliation and leaves inventory and local order creation untouched. The operator verifies the receipt and payment against the configured test account. A fresh-MFA resolution requires authenticated provider evidence and records the actor, reason, time, original case and normalized payment and refund evidence. A late capture without a SHOP order requires verified full repayment. Its corrective evidence is recorded on the original case.

Refunds use an independent requester and fresh-MFA approver, the original integer amounts and currency, and existing commitment limits. Razorpay normal refunds require at least 100 paise. SHOP prevents partial requests that would strand a smaller balance. An authenticated provider history check precedes the normal refund POST. SHOP persists the idempotency key and reconciles uncertain results through the provider read APIs. Pending and uncertain refunds remain committed. A provider-confirmed failed refund preserves the original row and idempotency key. Fresh-MFA review of the authenticated payment and consistent provider history removes the spending hold. A new request still needs independent approval. Refund confirmation leaves stock unchanged. [Refund idempotency](https://razorpay.com/docs/api/refunds/create-normal)

The financial ledger and exports identify the sandbox scope and exclude Razorpay test records from the ordinary Stripe reporting scope. Captured amounts and provider-confirmed refunds are distinct from bank settlements. GST snapshots remain immutable. New payment records do not authorize statutory invoices.

See [sandbox setup, reconciliation and rollback](../guides/RAZORPAY_SETUP.md).
