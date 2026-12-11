-- CreateTable
CREATE TABLE "staff_authenticators" (
    "user_id" TEXT NOT NULL PRIMARY KEY,
    "secret" TEXT NOT NULL,
    "last_step" INTEGER NOT NULL,
    CONSTRAINT "staff_authenticators_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "staff_recovery_codes" (
    "expires_at" DATETIME NOT NULL,
    "digest" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    CONSTRAINT "staff_recovery_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "staff_challenges" (
    "digest" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "purpose" TEXT NOT NULL,
    "expires_at" DATETIME NOT NULL,
    "return_to" TEXT NOT NULL,
    "pending" TEXT,
    CONSTRAINT "staff_challenges_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "staff_sessions" (
    "method" TEXT NOT NULL DEFAULT 'PASSWORD_TOTP',
    "id" TEXT NOT NULL PRIMARY KEY,
    "digest" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" DATETIME NOT NULL,
    "seen_at" DATETIME NOT NULL,
    "revoked_at" DATETIME,
    CONSTRAINT "staff_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "staff_recovery_codes_user_id_idx" ON "staff_recovery_codes"("user_id");

-- CreateIndex
CREATE INDEX "staff_challenges_user_id_purpose_idx" ON "staff_challenges"("user_id", "purpose");

-- CreateIndex
CREATE INDEX "staff_challenges_expires_at_idx" ON "staff_challenges"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "staff_sessions_digest_key" ON "staff_sessions"("digest");

-- CreateIndex
CREATE INDEX "staff_sessions_user_id_revoked_at_idx" ON "staff_sessions"("user_id", "revoked_at");

-- CreateIndex
CREATE INDEX "staff_sessions_expires_at_idx" ON "staff_sessions"("expires_at");
