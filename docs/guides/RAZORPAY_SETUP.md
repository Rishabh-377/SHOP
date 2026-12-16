# Razorpay sandbox setup and rollback

The launcher runs on `127.0.0.1:38549` in a persistent private project with a separate SQLite database and build, a synthetic Indian catalog and an authenticated maintenance job. Keep the project and its private runtime file together.

1. Use a dedicated Razorpay account in Test Mode and verify automatic capture for the methods and amounts you intend to test.
2. Put `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_ACCOUNT_ID`, a separate `RAZORPAY_WEBHOOK_SECRET` and `SHOP_RAZORPAY_AUTO_CAPTURE=1` in an owner-only `razorpay-sandbox.env` outside the worktree with permissions `0600`. Keep `SHOP_ENABLE_RAZORPAY_TEST_REFUNDS=0` until preparing a separately approved test refund.
3. Install the pinned dependencies as described in the [README](../../README.md), then run the sandbox launcher.

   ```sh
   npm run staging:razorpay -- init /absolute/private/path/razorpay-sandbox.env
   ```

4. Open <http://127.0.0.1:38549>. Use synthetic customer details and provider-approved test methods. Follow the printed owner-only demo account and activation paths for merchant access. The application polls authenticated provider reads on localhost. `npm run test:e2e:razorpay` uses a deterministic provider simulation.
5. Review open cases in `/admin/payments`. Find an uncertain order in the Razorpay Test Dashboard by the SHOP receipt, then use the fresh-MFA evidence check. If a late capture has no SHOP order, execute any separately authorized corrective test refund in the Razorpay dashboard. Use **Verify and resolve case** to enter the original provider order, payment and qualifying refund IDs, a reason and fresh credentials. A partial or pending correction keeps the case open. Open and resolved case history remains visible.

A separately authorized reachable test endpoint should use a dedicated signing secret and subscribe to `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.created`, `refund.processed` and `refund.failed`. During secret rotation, account for deliveries signed with the original secret. The local profile accepts one signing secret at a time. [Razorpay workflow](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) · [Webhook rotation and validation](https://razorpay.com/docs/webhooks/validate-test/)

## Resume, backup and recovery

Initialization prints the canonical project path under `~/.shop-razorpay`, or under a supplied private parent. Stop the launcher with Ctrl-C and wait for it to report that the sandbox was retained. To resume the same checkout, staff sessions, MFA enrollment and pending financial work, run:

```sh
npm run staging:razorpay -- resume /absolute/path/shop-razorpay-PROJECT /absolute/private/path/razorpay-sandbox.env
```

Resume reuses the original application build, database, runtime signing secret, MFA key and operation worker token. It does not reseed or rebuild. The runtime file is owner-only and is bound to the database by an initialization record. The provider keys stay in the separate credential file. Resume requires the original Razorpay test account and publishable key ID. Use the printed canonical paths. A second worker is refused by the project lock and the loopback listener. For an abrupt termination, verify the launcher PID and loopback listener are stopped before removing a stale `.sandbox.lock`.

Stop the launcher before taking a filesystem backup. Copy the full project into an owner-only location, preserving file modes and its `shop-razorpay-*` directory name. Keep the database, any SQLite sidecars, the private runtime file and the synthetic staff account files together. Store the provider credential file separately. Validate a restored backup offline and start only one copy after the original listener has stopped. Sandbox projects created before persistent initialization have no saved runtime secret or MFA key. Preserve their data for investigation.

A linked checkout is checked every 30 seconds initially, every 15 minutes after an hour and every six hours after one day. Eight consecutive provider failures or seven days without a verified capture move it to merchant review. Timeout backoff increases up to roughly four hours before escalation. A lease protects each check and expires after two minutes if the worker stops. Older or escalated captures can still appear through a verified webhook or fresh staff recheck. Expiry releases a local hold without deciding the provider’s payment outcome.

## Rollback

Stop new checkout sessions, preserve the private database and account evidence, and reconcile pending payments and refunds before stopping the worker. Rehearse the previous application checkpoint against a database copy. The migration is additive. Retain its evidence tables for finance and investigation. A full restore from a verified backup requires a separate data recovery decision because it can omit newer records.

Actual hosted checkout, delivery from Razorpay, account onboarding and capture settings require owner-provisioned test credentials and a separate rehearsal. Production release also requires operating procedures for refunds, bank settlements and statutory GST.
