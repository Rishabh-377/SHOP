BEGIN;
-- CreateTable
CREATE TABLE "refunds" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "payment_intent_id" TEXT,
    "charge_id" TEXT,
    "provider_refund_id" TEXT,
    "request_key" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "source" TEXT NOT NULL,
    "requested_by" TEXT,
    "approved_by" TEXT,
    "approved_at" TIMESTAMP(3),
    "first_attempt_at" TIMESTAMP(3),
    "retry_after" TIMESTAMP(3),
    "confirmed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "refund_amount_positive" CHECK (amount > 0),
    CONSTRAINT "refund_state_valid" CHECK (status IN ('REQUESTED', 'PENDING', 'SUCCEEDED', 'FAILED', 'REJECTED')),
    CONSTRAINT "refund_source_valid" CHECK (source IN ('SHOP', 'STRIPE', 'DEMO')),
    CONSTRAINT "refund_dual_approval" CHECK (source <> 'SHOP' OR approved_by IS NULL OR (requested_by IS NOT NULL AND approved_by <> requested_by)),
    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refund_exceptions" (
    "key" TEXT NOT NULL,
    "provider_refund_id" TEXT NOT NULL,
    "payment_intent_id" TEXT,
    "order_id" TEXT,
    "event_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refund_exceptions_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "refunds_provider_refund_id_key" ON "refunds"("provider_refund_id");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_request_key_key" ON "refunds"("request_key");

-- CreateIndex
CREATE INDEX "refunds_order_id_status_idx" ON "refunds"("order_id", "status");

-- CreateIndex
CREATE INDEX "refunds_source_status_retry_after_idx" ON "refunds"("source", "status", "retry_after");

-- CreateIndex
CREATE INDEX "refund_exceptions_order_id_idx" ON "refund_exceptions"("order_id");

-- CreateIndex
CREATE INDEX "refund_exceptions_created_at_idx" ON "refund_exceptions"("created_at");

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund_exceptions" ADD CONSTRAINT "refund_exceptions_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
