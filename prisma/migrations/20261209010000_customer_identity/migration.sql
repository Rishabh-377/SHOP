BEGIN;
ALTER TABLE "users" ADD COLUMN "email_verified_at" TIMESTAMP(3);
CREATE UNIQUE INDEX "users_email_casefold_key" ON "users"(lower("email"));
CREATE TABLE "identity_tokens" (
  "digest" TEXT NOT NULL PRIMARY KEY,
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "purpose" TEXT NOT NULL,
  "target" TEXT,
  "issued_at" TIMESTAMP(3) NOT NULL,
  "expires_at" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "identity_tokens_user_id_purpose_key" ON "identity_tokens"("user_id", "purpose");
CREATE INDEX "identity_tokens_expires_at_idx" ON "identity_tokens"("expires_at");
CREATE TABLE "request_limits" (
  "key" TEXT NOT NULL PRIMARY KEY,
  "count" INTEGER NOT NULL,
  "expires_at" INTEGER NOT NULL
);
CREATE INDEX "request_limits_expires_at_idx" ON "request_limits"("expires_at");
CREATE TABLE "guest_recovery_tokens" (
  "digest" TEXT NOT NULL PRIMARY KEY,
  "order_id" TEXT NOT NULL REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "expires_at" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "guest_recovery_tokens_order_id_key" ON "guest_recovery_tokens"("order_id");
CREATE INDEX "guest_recovery_tokens_expires_at_idx" ON "guest_recovery_tokens"("expires_at");
COMMIT;
