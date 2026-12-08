-- CreateTable
CREATE TABLE "checkout_attempts" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT,
    "coupon_id" TEXT,
    "quote_hash" TEXT NOT NULL,
    "snapshot" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "total_amount" INTEGER NOT NULL,
    "payment_intent_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "failed_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "payment_reconciliations" (
    "payment_intent_id" TEXT NOT NULL PRIMARY KEY,
    "attempt_id" TEXT,
    "event_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "received_amount" INTEGER NOT NULL,
    "expected_amount" INTEGER,
    "currency" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "checkout_attempts_payment_intent_id_key" ON "checkout_attempts"("payment_intent_id");
