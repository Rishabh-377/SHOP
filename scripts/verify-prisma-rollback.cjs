const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { createHash, randomBytes } = require("node:crypto");
const { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { initializeDevelopmentDatabase } = require("./dev-database.cjs");
const { createDatabaseAdapter } = require("./prisma-adapter.cjs");

const current = resolve(__dirname, "..");
const prior = process.argv[2] && resolve(process.argv[2]);
if (!prior || require(join(prior, "node_modules/@prisma/client/package.json")).version !== "6.19.3") {
  throw new Error("Provide the path to an installed Prisma 6.19.3 SHOP checkout.");
}

const sha = file => createHash("sha256").update(readFileSync(file)).digest("hex");
const migrationDir = "prisma/migrations";
const migrations = readdirSync(join(current, migrationDir), { withFileTypes: true }).filter(item => item.isDirectory()).map(item => item.name);
const checksums = migrations.map(name => {
  const file = join(migrationDir, name, "migration.sql");
  const checksum = sha(join(current, file));
  assert.equal(checksum, sha(join(prior, file)));
  return { migration_name: name, checksum };
});
for (const file of readdirSync(join(prior, "prisma")).filter(name => name.endsWith("_sqlite.sql"))) {
  assert.equal(sha(join(current, "prisma", file)), sha(join(prior, "prisma", file)));
}

function cli(root, database, args) {
  execFileSync(process.execPath, [join(root, "node_modules/prisma/build/index.js"), ...args], {
    cwd: root, env: { ...process.env, DATABASE_URL: database }, stdio: ["ignore", "ignore", "inherit"],
  });
}

function generate(directory, root, provider, database, legacy) {
  const side = join(directory, legacy ? "legacy" : "current");
  mkdirSync(side);
  symlinkSync(join(root, "node_modules"), join(side, "node_modules"), "dir");
  const schema = join(side, "schema.prisma");
  const source = readFileSync(join(root, provider === "sqlite" ? "prisma/schema.prisma" : "prisma/schema.postgresql.prisma"), "utf8");
  writeFileSync(schema, legacy ? source.replace('provider = "prisma-client-js"', 'provider = "prisma-client-js"\n  output = "./client"') :
    source.replace("../src/generated/prisma", "./client"));
  if (legacy) cli(root, database, ["generate", "--schema", schema]);
  else {
    const config = join(side, "prisma7.config.ts");
    writeFileSync(config, 'import { defineConfig } from "prisma/config"; export default defineConfig({ schema: "./schema.prisma", datasource: { url: process.env.DATABASE_URL } });');
    cli(root, database, ["generate", "--config", config]);
  }
  return require(join(side, legacy ? "client" : "client/client.ts")).PrismaClient;
}

const timestamp = new Date("2025-08-15T12:34:56.789Z");
async function writeFixture(db, id) {
  await db.$transaction(async tx => {
    const idFor = kind => `${kind}-${id}`;
    const userId = idFor("customer");
    const productId = idFor("product");
    const attemptId = idFor("attempt");
    const orderId = idFor("order");
    await tx.user.create({ data: { id: userId, email: `${id}@example.test`, passwordHash: "unusable-fixture-hash", emailVerifiedAt: timestamp } });
    await tx.identityToken.create({ data: { digest: idFor("unusable-token"), userId, purpose: "RESET", issuedAt: timestamp, expiresAt: new Date(timestamp.getTime() + 60000) } });
    await tx.product.create({ data: { id: productId, title: "Fixture", slug: productId, description: "Synthetic checkout item", priceInCents: 1250, inventoryCount: 7, reservedCount: 1, imageUrl: "/demo/kettle.webp" } });
    await tx.coupon.create({ data: { id: idFor("coupon"), code: idFor("coupon"), discountType: "FIXED", discountValue: 100, currentUses: 1 } });
    await tx.checkoutAttempt.create({ data: { id: attemptId, userId, couponId: idFor("coupon"), quoteHash: "fixture", snapshot: '{"total":1150}', currency: "usd", totalAmount: 1150, createdAt: timestamp } });
    await tx.stockReservation.create({ data: { attemptId, productId, quantity: 1, expiresAt: timestamp } });
    await tx.order.create({ data: { id: orderId, userId, customerEmail: `${id}@example.test`, totalAmount: 1150, subtotalAmount: 1250, discountAmount: 100, couponId: idFor("coupon"),
      items: { create: { productId, quantity: 1, priceAtPurchase: 1250 } } } });
    await tx.auditLog.create({ data: { userId, action: "ROLLBACK_COMPATIBILITY_FIXTURE", targetId: orderId } });
  }, { isolationLevel: "Serializable" });
}

async function snapshot(db, id) {
  const order = await db.order.findUniqueOrThrow({ where: { id: `order-${id}` }, include: { items: { include: { product: true } }, coupon: true, user: { include: { identityTokens: true } } } });
  const attempt = await db.checkoutAttempt.findUniqueOrThrow({ where: { id: `attempt-${id}` }, include: { reservations: true } });
  const audits = await db.auditLog.count({ where: { targetId: order.id } });
  assert.equal(order.totalAmount, order.subtotalAmount - order.discountAmount);
  assert.equal(attempt.totalAmount, order.totalAmount);
  assert.equal(order.items[0].priceAtPurchase, 1250);
  assert.equal(order.coupon.currentUses, 1);
  assert.equal(order.items[0].product.reservedCount, attempt.reservations[0].quantity);
  assert.deepEqual(order.user.emailVerifiedAt, timestamp);
  assert.deepEqual(order.user.identityTokens[0].issuedAt, timestamp);
  assert.equal(audits, 1);
  return { order, attempt };
}

async function main() {
  const directory = mkdtempSync(join(tmpdir(), "shop-prisma-rollback-"));
  const file = join(directory, "rollback.db");
  const target = process.env.SHOP_ROLLBACK_POSTGRES_URL;
  let database = `file:${file}`;
  let provider = "sqlite";
  let cliDatabase;
  try {
    if (target) {
      const parsed = new URL(target);
      if (!["postgresql:", "postgres:"].includes(parsed.protocol) ||
          !["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname) ||
          !/^\/shop_phase5c_[a-z0-9_]+$/.test(parsed.pathname) || parsed.search || parsed.hash) {
        throw new Error("Use an empty-loopback fixture database named shop_phase5c_<name> without URL options.");
      }
      parsed.searchParams.set("schema", `rollback_${randomBytes(8).toString("hex")}`);
      database = parsed.href;
      cliDatabase = database;
      provider = "postgres";
      cli(prior, database, ["migrate", "deploy", "--schema", "prisma/schema.postgresql.prisma"]);
    } else {
      initializeDevelopmentDatabase(file);
    }
    const V6 = generate(directory, prior, provider, database, true);
    const V7 = generate(directory, current, provider, database, false);
    let baseline;
    let upgraded;
    const before = new V6({ datasourceUrl: database });
    try {
      await writeFixture(before, "v6");
      baseline = await snapshot(before, "v6");
    } finally { await before.$disconnect(); }
    if (cliDatabase) cli(current, cliDatabase, ["migrate", "deploy", "--config", "prisma.postgresql.config.ts"]);
    const during = new V7({ adapter: createDatabaseAdapter(database) });
    try {
      assert.deepEqual(await snapshot(during, "v6"), baseline);
      await writeFixture(during, "v7");
      upgraded = await snapshot(during, "v7");
    } finally { await during.$disconnect(); }
    const after = new V6({ datasourceUrl: database });
    try {
      assert.deepEqual(await snapshot(after, "v6"), baseline);
      assert.deepEqual(await snapshot(after, "v7"), upgraded);
      if (cliDatabase) {
        const applied = await after.$queryRaw`SELECT migration_name, checksum FROM "_prisma_migrations" ORDER BY migration_name`;
        assert.deepEqual(applied, checksums.sort((a, b) => a.migration_name.localeCompare(b.migration_name)));
      } else {
        const integrity = new DatabaseSync(file, { readOnly: true });
        try {
          assert.deepEqual(integrity.prepare("PRAGMA foreign_key_check").all(), []);
          assert.equal(integrity.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
        } finally { integrity.close(); }
      }
    } finally { await after.$disconnect(); }
    console.log(`${provider}: Prisma 6 → 7 → 6 passed. Both write sets, financial and identity invariants, and historical migration checksums verified.`);
  } finally { rmSync(directory, { recursive: true, force: true }); }
}

main().catch(error => { console.error(error.name, error.code ?? "rollback verification failed"); process.exitCode = 1; });
