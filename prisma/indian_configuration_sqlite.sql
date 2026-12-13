
CREATE TABLE "indian_commerce_settings" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "configuration" TEXT NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "updated_at" DATETIME NOT NULL
);
CREATE TABLE "product_tax_classifications" (
  "product_id" TEXT NOT NULL,
  "effective_from" TEXT NOT NULL,
  "classification" TEXT NOT NULL,
  PRIMARY KEY ("product_id", "effective_from"),
  FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
