
CREATE TABLE "financial_document_sequences" (
  "financial_year" INTEGER NOT NULL PRIMARY KEY,
  "last_number" INTEGER NOT NULL CHECK ("last_number" BETWEEN 1 AND 99999999)
);
CREATE TABLE "financial_documents" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "order_id" TEXT NOT NULL REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "refund_id" TEXT REFERENCES "refunds"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "return_id" TEXT REFERENCES "return_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "key" TEXT NOT NULL,
  "financial_year" INTEGER NOT NULL,
  "number" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "currency" TEXT NOT NULL,
  "snapshot" TEXT NOT NULL,
  "amount" INTEGER NOT NULL,
  "issued_at" DATETIME NOT NULL
);
CREATE UNIQUE INDEX "financial_documents_key_key" ON "financial_documents"("key");
CREATE UNIQUE INDEX "financial_documents_refund_id_key" ON "financial_documents"("refund_id");
CREATE UNIQUE INDEX "financial_documents_return_id_key" ON "financial_documents"("return_id");
CREATE UNIQUE INDEX "financial_documents_financial_year_number_key" ON "financial_documents"("financial_year", "number");
CREATE INDEX "financial_documents_order_id_kind_idx" ON "financial_documents"("order_id", "kind");

CREATE TRIGGER "financial_documents_no_update" BEFORE UPDATE ON "financial_documents"
BEGIN SELECT RAISE(ABORT, 'Issued financial documents are immutable'); END;
CREATE TRIGGER "financial_documents_no_delete" BEFORE DELETE ON "financial_documents"
BEGIN SELECT RAISE(ABORT, 'Issued financial documents are immutable'); END;
