CREATE TABLE "merchant_settings" (
  "id" TEXT NOT NULL PRIMARY KEY CHECK ("id" = 'store'),
  "name" TEXT NOT NULL,
  "headline" TEXT NOT NULL,
  "support_email" TEXT NOT NULL,
  "contact" TEXT NOT NULL,
  "business_address" TEXT NOT NULL,
  "announcement" TEXT NOT NULL,
  "return_policy" TEXT NOT NULL,
  "shipping_policy" TEXT NOT NULL,
  "order_notification_preference" BOOLEAN NOT NULL DEFAULT false,
  "low_stock_default" INTEGER NOT NULL DEFAULT 5 CHECK ("low_stock_default" BETWEEN 0 AND 999999),
  "reporting_offset_minutes" INTEGER NOT NULL DEFAULT 0 CHECK ("reporting_offset_minutes" BETWEEN -720 AND 840 AND "reporting_offset_minutes" % 15 = 0)
);
