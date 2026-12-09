PRAGMA foreign_keys=ON;
BEGIN;
ALTER TABLE "products" ADD COLUMN "reserved_count" INTEGER NOT NULL DEFAULT 0
    CHECK ("inventory_count" >= 0 AND "reserved_count" >= 0 AND "inventory_count" + "reserved_count" <= 2147483647);

-- AlterTable
ALTER TABLE "checkout_attempts" ADD COLUMN "cleanup_after" DATETIME;
ALTER TABLE "checkout_attempts" ADD COLUMN "cleanup_error" TEXT;
ALTER TABLE "checkout_attempts" ADD COLUMN "reservation_expires_at" DATETIME;

-- CreateTable
CREATE TABLE "stock_reservations" (
    "attempt_id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" DATETIME NOT NULL,
    "captured_at" DATETIME,
    "released_at" DATETIME,
    "release_reason" TEXT,

    CONSTRAINT "stock_reservation_valid" CHECK ("quantity" BETWEEN 1 AND 99 AND "status" IN ('ACTIVE', 'CANCELLATION_PENDING', 'CAPTURED', 'RELEASED')),
    PRIMARY KEY ("attempt_id", "product_id"),
    CONSTRAINT "stock_reservations_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "checkout_attempts" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "stock_reservations_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "stock_reservations_product_id_status_idx" ON "stock_reservations"("product_id", "status");

-- CreateIndex
CREATE INDEX "stock_reservations_status_expires_at_idx" ON "stock_reservations"("status", "expires_at");

-- CreateIndex
CREATE INDEX "checkout_attempts_status_reservation_expires_at_cleanup_after_idx" ON "checkout_attempts"("status", "reservation_expires_at", "cleanup_after");
COMMIT;
