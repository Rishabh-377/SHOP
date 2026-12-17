CREATE TABLE "storefront_revisions" (
  "id" TEXT NOT NULL PRIMARY KEY, "payload" TEXT NOT NULL, "actor" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE "storefront_workspace" (
  "id" TEXT NOT NULL PRIMARY KEY, "version" INTEGER NOT NULL DEFAULT 0, "draft" TEXT,
  "published_id" TEXT REFERENCES "storefront_revisions"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE TABLE "storefront_assets" (
  "id" TEXT NOT NULL PRIMARY KEY, "bytes" BYTEA NOT NULL, "width" INTEGER NOT NULL, "height" INTEGER NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "published_at" TIMESTAMP(3)
);
CREATE INDEX "storefront_revisions_created_at_idx" ON "storefront_revisions"("created_at");
