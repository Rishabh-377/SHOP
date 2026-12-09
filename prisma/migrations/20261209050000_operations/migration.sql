BEGIN;
-- CreateTable
CREATE TABLE "operational_heartbeats" (
    "job" TEXT NOT NULL,
    "lease" TEXT,
    "lease_until" TIMESTAMP(3),
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "succeeded_at" TIMESTAMP(3),
    "result" TEXT,

    CONSTRAINT "operational_heartbeats_pkey" PRIMARY KEY ("job")
);
COMMIT;
