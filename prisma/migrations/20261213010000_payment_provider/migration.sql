BEGIN;
ALTER TABLE "refunds" ADD COLUMN "razorpay_payment_id" TEXT;

CREATE TABLE "provider_checkouts" (
  "attempt_id" TEXT NOT NULL PRIMARY KEY REFERENCES "checkout_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "provider" TEXT NOT NULL,
  "environment" TEXT NOT NULL,
  "account" TEXT NOT NULL,
  "receipt" TEXT NOT NULL,
  "provider_order_id" TEXT,
  "provider_payment_id" TEXT,
  "order_id" TEXT REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "state" TEXT NOT NULL DEFAULT 'READY',
  "captured_amount" INTEGER,
    "observed_payment_state" TEXT,
  "snapshot_digest" TEXT NOT NULL,
  "contact_snapshot" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "provider_checkouts_receipt_key" ON "provider_checkouts"("receipt");
CREATE UNIQUE INDEX "provider_checkouts_provider_order_id_key" ON "provider_checkouts"("provider_order_id");
CREATE UNIQUE INDEX "provider_checkouts_provider_payment_id_key" ON "provider_checkouts"("provider_payment_id");
CREATE UNIQUE INDEX "provider_checkouts_order_id_key" ON "provider_checkouts"("order_id");
CREATE INDEX "provider_checkouts_state_updated_at_idx" ON "provider_checkouts"("state", "updated_at");

CREATE TABLE "provider_payment_issues" (
  "key" TEXT NOT NULL PRIMARY KEY,
  "attempt_id" TEXT,
  "provider_order_id" TEXT,
  "provider_reference" TEXT NOT NULL,
  "account" TEXT NOT NULL,
  "environment" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "amount" INTEGER,
  "currency" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolved_at" TIMESTAMP(3)
);
CREATE INDEX "provider_payment_issues_attempt_id_idx" ON "provider_payment_issues"("attempt_id");
CREATE INDEX "provider_payment_issues_resolved_at_created_at_idx" ON "provider_payment_issues"("resolved_at", "created_at");

CREATE TABLE "provider_webhook_events" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "account" TEXT NOT NULL,
  "environment" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "provider_order_id" TEXT,
  "reference" TEXT NOT NULL,
  "digest" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "retry_at" TIMESTAMP(3),
  "processed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "provider_webhook_events_processed_at_retry_at_created_at_idx" ON "provider_webhook_events"("processed_at", "retry_at", "created_at");
COMMIT;

ALTER TABLE "refunds" ADD COLUMN "razorpay_idempotency_key" TEXT;
CREATE UNIQUE INDEX "refunds_razorpay_idempotency_key_key" ON "refunds" ("razorpay_idempotency_key");
