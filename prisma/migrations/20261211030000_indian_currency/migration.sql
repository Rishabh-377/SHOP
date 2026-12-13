BEGIN;
-- Existing catalog, coupon, and order creation paths exclusively used USD.
-- Explicit conflicting payment or refund evidence is retained and flagged by NULL currency.
ALTER TABLE "products" ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'usd';
ALTER TABLE "coupons" ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'usd';
ALTER TABLE "orders" ADD COLUMN "currency" TEXT DEFAULT 'usd';
ALTER TABLE "orders" ADD COLUMN "tax_amount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "orders" ADD COLUMN "financial_snapshot" TEXT;
ALTER TABLE "addresses" ADD COLUMN "phone" TEXT;
ALTER TABLE "addresses" ADD COLUMN "locality" TEXT;
ALTER TABLE "addresses" ADD COLUMN "landmark" TEXT;
UPDATE "orders" SET "currency" = NULL
WHERE EXISTS (
  SELECT 1 FROM "checkout_attempts" AS a
  WHERE a."payment_intent_id" = "orders"."payment_intent_id" AND a."currency" <> 'usd'
) OR EXISTS (
  SELECT 1 FROM "refunds" AS r WHERE r."order_id" = "orders"."id" AND r."currency" <> 'usd'
);
COMMIT;
