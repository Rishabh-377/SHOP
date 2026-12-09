-- CreateTable
CREATE TABLE "operational_heartbeats" (
    "job" TEXT NOT NULL PRIMARY KEY,
    "lease" TEXT,
    "lease_until" DATETIME,
    "started_at" DATETIME,
    "finished_at" DATETIME,
    "succeeded_at" DATETIME,
    "result" TEXT
);
