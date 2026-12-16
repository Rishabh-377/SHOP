# Razorpay sandbox setup and rollback

The launcher runs on `127.0.0.1:38549` with a disposable project, a separate SQLite database and build, a synthetic Indian catalog and an authenticated maintenance job. Keep the private project it prints while any payment needs investigation.

1. Use a dedicated Razorpay account in Test Mode and verify automatic capture for the methods and amounts you intend to test.
2. Put `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_ACCOUNT_ID`, a separate `RAZORPAY_WEBHOOK_SECRET` and `SHOP_RAZORPAY_AUTO_CAPTURE=1` in an owner-only `razorpay-sandbox.env` outside the worktree with permissions `0600`. Keep `SHOP_ENABLE_RAZORPAY_TEST_REFUNDS=0` until preparing a separately approved test refund.
3. Install the pinned dependencies as described in the [README](../../README.md), then run the sandbox launcher.

   ```sh
   npm run staging:razorpay -- /absolute/private/path/razorpay-sandbox.env
   ```

4. Open <http://127.0.0.1:38549>. Use synthetic customer details and provider-approved test methods. Follow the printed owner-only demo account and activation paths for merchant access. The application polls authenticated provider reads on localhost. `npm run test:e2e:razorpay` uses a deterministic provider simulation.
5. Review open cases in `/admin/payments`. Find an uncertain order in the Razorpay Test Dashboard by the SHOP receipt, then use the fresh-MFA evidence check. If a late captured payment has no local order, follow the separate approved test refund procedure in the provider dashboard and retain the evidence. Open cases and original stock records remain visible.

A separately authorized reachable test endpoint should use a dedicated signing secret and subscribe to `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.created`, `refund.processed` and `refund.failed`. During secret rotation, account for deliveries signed with the original secret. The local profile accepts one signing secret at a time. [Razorpay workflow](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) · [Webhook rotation and validation](https://razorpay.com/docs/webhooks/validate-test/)

## Rollback

Stop new checkout sessions, preserve the private database and account evidence, and reconcile pending payments and refunds before stopping the worker. Rehearse the previous application checkpoint against a database copy. The migration is additive. Retain its evidence tables for finance and investigation. A full restore from a verified backup requires a separate data recovery decision because it can omit newer records.

Actual hosted checkout, delivery from Razorpay, account onboarding and capture settings require owner-provisioned test credentials and a separate rehearsal. Production release also requires operating procedures for refunds, bank settlements and statutory GST.
