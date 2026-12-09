BEGIN;
-- CreateTable
CREATE TABLE "fulfillment_events" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "previous" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "carrier" TEXT,
    "tracking" TEXT,
    "private_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fulfillment_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reconciliation_reviews" (
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "evidence_id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "assignee_id" TEXT,
    "proposed_by" TEXT,
    "resolved_by" TEXT,
    "reason" TEXT,
    "evidence" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "resolved_at" TIMESTAMP(3),

    CONSTRAINT "reconciliation_reviews_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "reconciliation_review_events" (
    "id" TEXT NOT NULL,
    "review_key" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "previous" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reconciliation_review_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "fulfillment_events_order_id_created_at_idx" ON "fulfillment_events"("order_id", "created_at");

-- CreateIndex
CREATE INDEX "reconciliation_reviews_status_updated_at_idx" ON "reconciliation_reviews"("status", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "reconciliation_reviews_kind_evidence_id_key" ON "reconciliation_reviews"("kind", "evidence_id");

-- CreateIndex
CREATE INDEX "reconciliation_review_events_review_key_created_at_idx" ON "reconciliation_review_events"("review_key", "created_at");

-- AddForeignKey
ALTER TABLE "fulfillment_events" ADD CONSTRAINT "fulfillment_events_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reconciliation_review_events" ADD CONSTRAINT "reconciliation_review_events_review_key_fkey" FOREIGN KEY ("review_key") REFERENCES "reconciliation_reviews"("key") ON DELETE RESTRICT ON UPDATE CASCADE;
COMMIT;
