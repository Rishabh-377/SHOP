-- CreateTable
CREATE TABLE "checkout_attempts" (
    "id" TEXT NOT NULL,
    "user_id" TEXT,
    "coupon_id" TEXT,
    "quote_hash" TEXT NOT NULL,
    "snapshot" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "total_amount" INTEGER NOT NULL,
    "payment_intent_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "failed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "checkout_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_reconciliations" (
    "payment_intent_id" TEXT NOT NULL,
    "attempt_id" TEXT,
    "event_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "received_amount" INTEGER NOT NULL,
    "expected_amount" INTEGER,
    "currency" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_reconciliations_pkey" PRIMARY KEY ("payment_intent_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "checkout_attempts_payment_intent_id_key" ON "checkout_attempts"("payment_intent_id");
