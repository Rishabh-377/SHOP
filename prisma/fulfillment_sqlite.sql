-- CreateTable
CREATE TABLE "fulfillment_events" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "order_id" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "previous" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "carrier" TEXT,
    "tracking" TEXT,
    "private_note" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "fulfillment_events_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "reconciliation_reviews" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "kind" TEXT NOT NULL,
    "evidence_id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "assignee_id" TEXT,
    "proposed_by" TEXT,
    "resolved_by" TEXT,
    "reason" TEXT,
    "evidence" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    "resolved_at" DATETIME
);

-- CreateTable
CREATE TABLE "reconciliation_review_events" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "review_key" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "previous" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "reconciliation_review_events_review_key_fkey" FOREIGN KEY ("review_key") REFERENCES "reconciliation_reviews" ("key") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "fulfillment_events_order_id_created_at_idx" ON "fulfillment_events"("order_id", "created_at");

-- CreateIndex
CREATE INDEX "reconciliation_reviews_status_updated_at_idx" ON "reconciliation_reviews"("status", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "reconciliation_reviews_kind_evidence_id_key" ON "reconciliation_reviews"("kind", "evidence_id");

-- CreateIndex
CREATE INDEX "reconciliation_review_events_review_key_created_at_idx" ON "reconciliation_review_events"("review_key", "created_at");

