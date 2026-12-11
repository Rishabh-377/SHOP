# SHOP local payment staging

Use this runbook on a developer machine with Node 24 and PostgreSQL 17. SHOP production and public staging deployments remain on hold. The staging launcher works from a Git checkout and copies tracked application files into a private temporary directory. It starts a new loopback-only PostgreSQL cluster on port 55438 and SHOP on port 38548, applies the actual PostgreSQL migrations, creates synthetic fixtures, and builds the production-mode Next.js app. It ignores inherited application credentials and workspace environment files. It generates separate database, session, cleanup, and fixture-login secrets. The launcher removes its private session file and stops its database when it exits. A new invocation creates a fresh fixture. No command resets a database.

## Local fixture setup

If PostgreSQL 17 is already installed, set `SHOP_POSTGRES_BIN` to its executable directory. On Apple Silicon macOS with Homebrew and nvm:

```sh
nvm install
nvm use
brew install postgresql@17
export SHOP_POSTGRES_BIN="$(brew --prefix postgresql@17)/bin"
npm run staging -- start --fixture
```

The launcher runs `npm ci --ignore-scripts --no-audit --no-fund`, explicitly generates Prisma with `prisma.postgresql.config.ts`, applies `prisma migrate deploy`, and seeds two synthetic users, one product and one coupon. Keep the launcher open. The directory and runtime session path appear in its output. Inspect `session.env` locally for `SHOP_STAGE_ADMIN_PASSWORD` and `SHOP_STAGE_CUSTOMER_PASSWORD`. The site is at `http://127.0.0.1:38548`. The seed identities are `shop-staging-admin@example.test` and `shop-staging-customer@example.test`.

From another terminal, set `SHOP_STAGE_SESSION` to the printed session path and run:

```sh
npm run staging -- status "$SHOP_STAGE_SESSION"
npm run staging -- smoke "$SHOP_STAGE_SESSION"
npm run staging -- cleanup "$SHOP_STAGE_SESSION"
```

Smoke requires the offline fixture launcher. It uses the real application over HTTP and a new synthetic hold on real PostgreSQL. The Stripe SDK is directed to a refused loopback connection. Two workers race to claim expiry. The test checks that failed provider lookup preserves stock and coupon capacity, then sends a locally signed cancellation twice and checks exactly-once release. Test-only rows are retained until that disposable run is discarded. The command provides local evidence only.

To test a bounded one-minute schedule with the disposable app still running:

```sh
for shop_tick in 1 2; do
  date -u '+%FT%TZ'
  npm run staging -- cleanup "$SHOP_STAGE_SESSION" || break
  if [ "$shop_tick" = 1 ]; then sleep 60; fi
done
```

## Stripe sandbox setup

1. In Stripe Dashboard, select a dedicated sandbox from the account picker. Enable card payments for that sandbox and record its name in the test evidence. Use the sandbox's test secret key as `STRIPE_SECRET_KEY` and its publishable key as `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`. [Stripe sandbox testing](https://docs.stripe.com/testing)
2. Install the Stripe CLI and authenticate in the browser to the same sandbox. Use a local terminal with private output. [Stripe CLI installation](https://github.com/stripe/stripe-cli#installation) · [CLI login](https://docs.stripe.com/cli/login)
3. Forward the three PaymentIntent events handled by SHOP to the loopback application. Use the CLI listener's own signing secret as `STRIPE_WEBHOOK_SECRET`. Keep the listener running while testing. [Stripe CLI listen](https://docs.stripe.com/cli/listen)

```sh
brew install stripe
stripe login
stripe listen \
  --events payment_intent.succeeded,payment_intent.payment_failed,payment_intent.canceled \
  --forward-to http://127.0.0.1:38548/api/webhooks/stripe
```

Create the ignored local configuration and open it in an editor. Keep keys and unredacted CLI output in your local session.

```sh
test -e .env.staging.local || install -m 600 staging.env.example .env.staging.local
chmod 600 .env.staging.local
${EDITOR:-vi} .env.staging.local
git check-ignore .env.staging.local
npm run staging -- start
```

| Setting | Purpose |
| --- | --- |
| `STRIPE_SECRET_KEY` | Sandbox `sk_test_` or restricted `rk_test_` key. The key needs the PaymentIntent permissions used by checkout and cleanup. |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Sandbox `pk_test_` key from the same Stripe sandbox. |
| `STRIPE_WEBHOOK_SECRET` | `whsec_` from this CLI listener, separate from any registered destination's secret. |
| `SENTRY_DSN` | Optional approved server-side staging destination. Blank by default. |
| `NEXT_PUBLIC_SENTRY_DSN` | Optional staging browser destination. Browser delivery also needs a reviewed CSP rule for the approved ingest origin. |
| `SHOP_POSTGRES_BIN` | PostgreSQL 17 executable directory from the operator shell. |
| `DATABASE_URL`, `AUTH_SECRET`, `STOCK_CLEANUP_TOKEN`, `NEXT_PUBLIC_APP_URL` | Launcher-generated. The database URL and app origin point to fixed loopback ports. The operator file is private. |
| `SHOP_ENV`, `NEXT_PUBLIC_SHOP_ENV`, `STOCK_RESERVATION_MINUTES` | Launcher sets `local-staging` and uses a 15-minute hold. |

The launcher rejects live keys, missing or placeholder credentials, and sessions that do not use its dedicated loopback endpoints. Key shape validation is local. Actual sandbox access, key pairing, and signed delivery must be proven by a completed purchase.

## Purchase checklist

Run one purchase in a signed-in Chrome context and one in a separate guest context. Use only synthetic names, email addresses, US shipping details, and Stripe test card data. Keep the administrator in a third browser context. Capture event type, masked PaymentIntent reference, timestamp, HTTP result, and observed balances. Keep card fields, client secrets, cookie values, raw events, and shipping details out of evidence.

1. Find **Staging Checkout Item**, add one unit to the cart, and apply `STAGE500` on checkout. Review a 2,400-cent subtotal, 500-cent discount, and 1,900-cent USD total. Test an invalid code separately. Start payment and verify the capacity is held before payment. The fixture begins with 12 stock units and 12 coupon uses available.
2. Pay using the [successful Stripe test card](https://docs.stripe.com/testing#cards). Verify one test-mode PaymentIntent for 1,900 cents. Watch the listener report the signed `payment_intent.succeeded` and the app's HTTP 200. An API-triggered generic Stripe fixture does not exercise this purchase because it lacks SHOP's attempt association.
3. Check that the cart stays populated until SHOP confirms the order and clears only after confirmation. Verify signed-in ownership in **Account → Orders** and the guest in the same browser that checked out. A fresh browser should have no guest access. Confirm one paid order, matching amount, and correct line items in **Admin → Orders**.
4. In a private local terminal, assign `SHOP_STAGE_INTENT` to the test PaymentIntent reference. Run the read-only verifier. It requires a PaymentIntent linked to this run and returns Boolean checks for sandbox mode, amount, currency, ownership, immutable order lines, stock balance and capture, coupon capacity, and reconciliation state. Run while the fixture is otherwise idle and before adjusting stock manually or introducing exceptional reconciliations.

```sh
npm run staging -- verify-payment "$SHOP_STAGE_SESSION" "$SHOP_STAGE_INTENT"
npm run staging -- status "$SHOP_STAGE_SESSION"
```

## Failure and recovery matrix

| Scenario | Current evidence | Sandbox rehearsal |
| --- | --- | --- |
| Signed-in and guest purchase | BLOCKED for real Stripe. Browser suite verified quote and unverified return behavior. Database tests verified signed synthetic success and order ownership. | Complete both purchase checklists. |
| Declined and retryable payment | Locally simulated for failed event processing. Browser decline through Stripe is BLOCKED. | Use the documented [generic decline card](https://docs.stripe.com/testing#declined-payments), keep the same checkout, change to the successful card and check one intent and order. Verify reservation persists and only one coupon use is consumed. |
| 3D Secure and success after retry | BLOCKED | Use Stripe's [3DS-required card](https://docs.stripe.com/testing#regulatory-cards), fail or dismiss the first challenge, then authorize a retry and verify the paid result. |
| Closed browser, abandoned checkout, expired hold and verified cancellation | Locally simulated with real PostgreSQL and signed synthetic cancellation. Real Stripe pending. | Start an intent and close the tab before paying. Observe the hold, wait at least 15 minutes, invoke cleanup, verify Stripe status `canceled` with zero funds, and verify stock and one coupon use return once. Separately close after submitting and verify server-side order delivery without the browser. |
| Duplicate and concurrent webhook delivery | Locally simulated. Signed synthetic retry and duplicate route execution plus concurrent database suite passed. Real provider redelivery BLOCKED. | On a separately authorized, durable sandbox endpoint, resend the same success event twice and compare row counts and totals. |
| Provider retry after 503 and delayed delivery | Locally simulated at HTTP 503 then subsequent signed 200. Actual Stripe retry behavior BLOCKED. | Use only an approved, disposable registered endpoint and a controlled one-off failure. Verify the actual retry schedule in Stripe before accepting delivery evidence. The local CLI listener alone is insufficient evidence for registered endpoint retries. |
| Processing at expiry or success while recovery is pending | Locally simulated. Confirmed processing retains inventory and later terminal state reconciles. A deterministic card-only processing window is unavailable. | Observe if the sandbox produces a realistic condition. Keep lab simulation evidence separate from Stripe verification. |
| Late success after a released hold | Locally simulated. The application records an exception and withholds fulfillment. | Preserve provider evidence if observed. Follow paid-exception procedure. |
| Delayed payment methods outside the configured card path | Not applicable to this card-only rehearsal. | Review payment-method scope separately before broadening what SHOP accepts. |

## Cleanup scheduling and monitoring

The private endpoint accepts an authenticated POST and claims batches of at most three expired attempts. Verify cancellation and zero funds before release. Processing payments, network failures, and ambiguous or unlinked payments retain their holds. Verified success uses the same reconciliation transaction as the webhook. The lease is 60 seconds and a failed claimed attempt is retried later. Staff can review errors and run a batch in **Admin → Orders**. Paid exceptions remain durable in the database.

At one tick per minute a worker can claim at most three attempts per minute and make up to six Stripe requests per tick, shared with checkout. Each cleanup Stripe call has a four-second budget and no SDK retry. Allow for database retries and measure actual execution and backlog before choosing host deadlines. Alert on repeated HTTP 503 or provider retry outcomes and old or growing holds. Treat Stripe's per-second and endpoint limits as shared limits, and monitor 429s before considering more workers. Vercel Hobby daily scheduling does not meet a one-minute requirement. An approved external scheduler needs support for authenticated POST, a secret store, a deadline below the lease window after load testing, retry with jitter, and monitoring. [Stripe limits](https://docs.stripe.com/rate-limits) · [Vercel cron limits](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing)

Collect structured server logs by environment. Alert on `stripe_webhook_retry`, `payment_reconciliation_required`, `stock_cleanup_failed`, repeated `stock_cleanup_needs_attention`, failed audit writes, and missing cleanup heartbeats. Use status output for active reservations, expired checkouts, cancellation-pending checkouts, oldest held reservation, and durable reconciliation counts. Existing records have no acknowledgment field. Track disposition in a restricted staff case ledger without deleting records. Expect per-event delivery retries to repeat a correlation ID. Avoid copying webhook payloads or exception stacks into logs or alert messages.

Sentry SDKs tag the staging environment and disable default personal data collection. Operational JSON events are server logs. Their delivery requires an approved log forwarder or monitor. Configure a separate staging project and test recipient, use a synthetic error including a non-sensitive marker, and verify arrival and alert routing before enabling monitoring elsewhere. SHOP adds no public diagnostics endpoint. Its internal cleanup responses require a bearer token and are private and not cacheable.

Filter forwarded logs to the approved event names above. Review the older generic error loggers before forwarding a whole-app stream.

## Staff exceptions and sandbox refund rehearsal

Start from the Stripe payment reference and attempt in **Admin → Orders** and the same environment's Stripe Dashboard. Preserve fulfillment state and evidence, record an internal case ID, and verify metadata, charged amount and currency, capture status, and any prior refund. Keep credentials and customer data out of the case narrative. Require a second reviewer before moving money or releasing a paid exception.

| Situation | Staff action |
| --- | --- |
| Amount or currency mismatch | Hold fulfillment. Compare the immutable snapshot with Stripe's intended and captured values. Escalate disposition to the payments operator. |
| Paid order with insufficient stock, or payment after release | Hold fulfillment and inventory changes. Confirm Stripe captured funds. Escalate to inventory and payments staff to approve replenishment or refund. |
| Unlinked PaymentIntent | Locate the intent by attempt metadata in Stripe and verify account, mode, amount, currency, and live status. Use **Verify Stripe reference** when **Admin → Orders** exposes the recovery form. For an unmatched paid intent without a verified checkout, leave it in review. |
| Duplicate payment | Compare distinct intent and charge IDs with the order. A duplicate event for a single intent does not imply a duplicate charge. Confirm the unintended charge and prior refund history before arranging a sandbox refund. |
| Cancelled fulfillment with captured funds | Confirm item shipment or return status separately. Fulfillment cancellation does not issue a refund. Track the approved refund and inventory disposition independently. |

For rehearsal, use only a successfully completed synthetic order in the same Stripe sandbox. Confirm sandbox mode, the PaymentIntent and charge, amount, and zero previous refunds. For webhook observation restart the matching CLI listener with the three payment events plus `refund.created,refund.updated,refund.failed,charge.refunded`. Continue using that listener's signing secret. From the sandbox Payment detail, use Stripe's refund action with the approved test amount. Confirm the refund object links to the test intent, correct amount and currency, and reaches its expected status. Check observed refund events by ID and HTTP response and record a sanitized result. SHOP acknowledges valid signed unhandled events and has no refund state transition. Confirm that it did not update its order payment state or restore stock. Stop at evidence capture. [Stripe refund documentation](https://docs.stripe.com/refunds)

## Exit criteria

- [ ] Real Stripe sandbox success through both authenticated and guest checkout.
- [ ] Decline, same-intent retry, 3DS, closed-browser delivery, and abandoned checkout verified.
- [ ] Cancellation, provider duplicates and retry delivery proven at the appropriate boundary.
- [ ] Sandbox refund rehearsed and approved monitoring route receives a synthetic alert.
- [ ] One-minute production scheduler, service limits, staff case ownership and refund policy approved.
- [ ] Customer account security gates in the [roadmap](../product/ROADMAP.md#phase-5e-handoff) satisfied.

## Resume after sandbox credential exposure

The previously used E-COM sandbox API secret and CLI webhook signing secret were reported exposed. Staging with that configuration was stopped gracefully and its database directory was retained. Rotate the API secret in the E-COM sandbox Dashboard and revoke the old key immediately. Replace the CLI forwarding signing secret with a fresh one. Restarting the same CLI listener can reuse its existing secret, so verify the replacement differs before resuming. If the CLI cannot provide a fresh secret, use a newly provisioned sandbox and listener or obtain replacement guidance from Stripe. Never reuse a compromised signing secret. [Stripe API key rotation](https://docs.stripe.com/keys#rotate-an-api-key) · [Stripe CLI listener](https://docs.stripe.com/cli/listen)

Put the replacement values only in the private, ignored `.env.staging.local`. Use its matching sandbox publishable key, keep the app bound to loopback, and relaunch once to load the replaced configuration. Resume with a signed-in browser purchase and a second browser context for the ownership check. Then use the recovery matrix and refund rehearsal above. Record only redacted outcomes and references.

## Phase 6 refund and operations rehearsal

The earlier refund-observation section describes the Phase 5E baseline. Phase 6 persists verified refunds without modifying the original purchase amount or inventory. Subscribe to `refund.created`, `refund.updated` and `refund.failed`. Enable `SHOP_ENABLE_STRIPE_TEST_REFUNDS=1` only with confirmed replacement sandbox credentials and separate requester and approver accounts. A timeout leaves a durable pending commitment. Review unresolved discrepancies in Admin → Reconciliation. The workflow never reruns an uncertain create past the safe idempotency interval. [Stripe refund API](https://docs.stripe.com/api/refunds/create) · [Stripe idempotency](https://docs.stripe.com/api/idempotent_requests)

## Next.js 16 staging build

The fixture launcher builds with Turbopack in the disposable staging checkout after applying and validating the PostgreSQL migrations and generating its own Prisma client. The smoke command continues to use signed synthetic events and checks cleanup authorization and exactly-once stock release. These fixtures exercise application behavior; real Stripe sandbox acceptance still requires rotated credentials and a separate pass.

## Staging staff MFA

The isolated fixture launcher puts the synthetic administrator activation in its existing private session file. Enter it after the fixture password, then complete authenticator setup. For an approved Stripe test-mode staging session, configure staging-specific `SHOP_MFA_KEYS` and `SHOP_MFA_ACTIVE_KEY` in the existing private staging configuration.
