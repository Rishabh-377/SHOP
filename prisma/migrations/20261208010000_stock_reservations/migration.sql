BEGIN;
-- AlterTable
ALTER TABLE "products" ADD COLUMN     "reserved_count" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "checkout_attempts" ADD COLUMN     "cleanup_after" TIMESTAMP(3),
ADD COLUMN     "cleanup_error" TEXT,
ADD COLUMN     "reservation_expires_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "stock_reservations" (
    "attempt_id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "captured_at" TIMESTAMP(3),
    "released_at" TIMESTAMP(3),
    "release_reason" TEXT,

    CONSTRAINT "stock_reservation_valid" CHECK ("quantity" BETWEEN 1 AND 99 AND "status" IN ('ACTIVE', 'CANCELLATION_PENDING', 'CAPTURED', 'RELEASED')),
    CONSTRAINT "stock_reservations_pkey" PRIMARY KEY ("attempt_id","product_id")
);

-- CreateIndex
CREATE INDEX "stock_reservations_product_id_status_idx" ON "stock_reservations"("product_id", "status");

-- CreateIndex
CREATE INDEX "stock_reservations_status_expires_at_idx" ON "stock_reservations"("status", "expires_at");

-- CreateIndex
CREATE INDEX "checkout_attempts_status_reservation_expires_at_cleanup_aft_idx" ON "checkout_attempts"("status", "reservation_expires_at", "cleanup_after");

-- AddForeignKey
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "checkout_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "products" ADD CONSTRAINT "products_stock_nonnegative"
    CHECK ("inventory_count" >= 0 AND "reserved_count" >= 0 AND "inventory_count"::bigint + "reserved_count" <= 2147483647);
COMMIT;
