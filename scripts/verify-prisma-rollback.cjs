const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { createHash, randomBytes } = require("node:crypto");
const { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { initializeDevelopmentDatabase } = require("./dev-database.cjs");
const { createDatabaseAdapter } = require("./prisma-adapter.cjs");
const { staffAllowed } = require("../src/lib/staff-permissions.ts");

const current = resolve(__dirname, "..");
const prior = process.argv[2] && resolve(process.argv[2]);
if (!prior || require(join(prior, "node_modules/@prisma/client/package.json")).version !== "6.19.3") {
  throw new Error("Provide the path to an installed Prisma 6.19.3 SHOP checkout.");
}

const sha = file => createHash("sha256").update(readFileSync(file)).digest("hex");
const migrationDir = "prisma/migrations";
const migrationNames = root => readdirSync(join(root, migrationDir), { withFileTypes: true })
  .filter(item => item.isDirectory()).map(item => item.name).sort();
const migrations = migrationNames(current);
assert.deepEqual(migrations, migrationNames(prior));
const checksums = migrations.map(name => {
  const file = join(migrationDir, name, "migration.sql");
  const checksum = sha(join(current, file));
  assert.equal(checksum, sha(join(prior, file)));
  return { migration_name: name, checksum };
});
for (const file of readdirSync(join(prior, "prisma")).filter(name => name.endsWith(".sql"))) {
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
const invalidatedAt = new Date(timestamp.getTime() + 1);
const expiresAt = new Date(timestamp.getTime() + 60000);
const fixtureId = id => kind => `${kind}-${id}`;
const restockReason = "One inspected unit restored";

function auditRows(id) {
  const key = fixtureId(id);
  return [
    { id: key("audit-1"), userId: key("customer"), action: "ROLLBACK_COMPATIBILITY_FIXTURE",
      targetId: key("order"), details: JSON.stringify({ totalMinor: 1150, currency: "usd" }) },
    { id: key("audit-2"), userId: key("owner"), action: "STAFF_ROLE",
      targetId: key("reviewer"), details: JSON.stringify({ role: "FINANCE", sessionVersion: 2 }) },
    { id: key("audit-3"), userId: key("reviewer"), action: "REFUND_APPROVED",
      targetId: key("refund-confirmed"), details: JSON.stringify({ amountMinor: 250, currency: "usd" }) },
  ].map(row => ({ ...row, userEmail: null, ipAddress: null, createdAt: invalidatedAt }));
}

function restockRow(id) {
  const key = fixtureId(id);
  return { returnItemId: key("return-item"), actorId: key("owner"), quantity: 1,
    reason: restockReason, createdAt: invalidatedAt };
}

async function writeOperations(tx, id) {
  const key = fixtureId(id);
  await tx.user.createMany({ data: [
    { id: key("owner"), email: `owner-${id}@example.test`, role: "ADMIN", staffRole: "OWNER", passwordHash: "unusable-fixture-hash" },
    { id: key("reviewer"), email: `reviewer-${id}@example.test`, role: "ADMIN", staffRole: "ANALYST", staffVersion: 1, passwordHash: "unusable-fixture-hash" },
  ] });
  assert.equal((await tx.user.updateMany({
    where: { id: key("reviewer"), staffVersion: 1 }, data: { staffRole: "FINANCE", staffVersion: { increment: 1 }, updatedAt: invalidatedAt },
  })).count, 1);
  assert.equal((await tx.user.updateMany({
    where: { id: key("customer"), updatedAt: timestamp }, data: { updatedAt: invalidatedAt },
  })).count, 1);

  const paymentIntentId = `pi_rollback_${id}`;
  await tx.checkoutAttempt.create({ data: { id: key("guest-attempt"), userId: null,
    status: "PAID", paymentIntentId, quoteHash: "fixture-guest", snapshot: '{"total":2500}', currency: "usd", totalAmount: 2500,
    createdAt: timestamp } });
  await tx.order.create({ data: { id: key("guest"), userId: null, customerEmail: `${id}@example.test`,
    paymentIntentId, paymentStatus: "PAID", fulfillmentStatus: "DELIVERED", deliveredAt: invalidatedAt,
    totalAmount: 2500, subtotalAmount: 2500, createdAt: timestamp,
    items: { create: { id: key("guest-line"), productId: key("product"), quantity: 2, priceAtPurchase: 1250 } },
    recoveryToken: { create: { digest: key("unusable-guest-digest"), expiresAt } },
  } });

  await tx.refund.createMany({ data: [
    { id: key("refund-confirmed"), requestKey: key("refund-confirmed"), amount: 250, status: "SUCCEEDED",
      providerRefundId: key("provider-refund"), approvedBy: key("reviewer"), approvedAt: timestamp, confirmedAt: invalidatedAt },
    { id: key("refund-pending"), requestKey: key("refund-pending"), amount: 500, status: "PENDING",
      approvedBy: key("reviewer"), approvedAt: invalidatedAt },
    { id: key("refund-failed"), requestKey: key("refund-failed"), amount: 1000, status: "FAILED" },
  ].map(row => ({ ...row, orderId: key("guest"), paymentIntentId, source: "SHOP", currency: "usd",
    reason: "RETURN", requestedBy: key("owner"), createdAt: timestamp })) });

  await tx.returnRequest.create({ data: { id: key("return"), orderId: key("guest"), requestKey: key("return"),
    status: "INSPECTED", reason: "WRONG_ITEM", comment: "Synthetic return", createdAt: timestamp, updatedAt: invalidatedAt,
    items: { create: { id: key("return-item"), orderItemId: key("guest-line"), quantity: 2, received: 1,
      disposition: "RESELLABLE", restock: { create: { actorId: key("owner"), quantity: 1, reason: restockReason, createdAt: invalidatedAt } } } },
    events: { create: { id: key("return-event"), actorId: key("owner"), action: "STOCK_RESTORED", createdAt: invalidatedAt } },
  } });
  await tx.product.update({ where: { id: key("product") }, data: { inventoryCount: { increment: 1 } } });
  await tx.inventoryMovement.createMany({ data: [
    { id: key("move-1"), type: "OPENING", availableDelta: 8, reservedDelta: 0, reason: "Synthetic opening", createdAt: timestamp },
    { id: key("move-2"), type: "RESERVE", availableDelta: -1, reservedDelta: 1, reference: key("attempt"), reason: "Synthetic hold", createdAt: timestamp },
    { id: key("move-3"), type: "RETURN", availableDelta: 1, reservedDelta: 0, actorId: key("owner"),
      reference: key("return-item"), reason: restockReason, createdAt: invalidatedAt },
  ].map(row => ({ ...row, productId: key("product") })) });
  await tx.auditLog.createMany({ data: auditRows(id) });
}

async function writeFixture(db, id) {
  await db.$transaction(async tx => {
    const idFor = fixtureId(id);
    const userId = idFor("customer");
    const productId = idFor("product");
    const attemptId = idFor("attempt");
    const orderId = idFor("order");
    await tx.user.create({ data: { id: userId, email: `${id}@example.test`, passwordHash: "unusable-fixture-hash", emailVerifiedAt: timestamp, updatedAt: timestamp } });
    await tx.identityToken.create({ data: { digest: idFor("unusable-token"), userId, purpose: "RESET", issuedAt: timestamp, expiresAt } });
    await tx.product.create({ data: { id: productId, title: "Fixture", slug: productId, description: "Synthetic checkout item", priceInCents: 1250, inventoryCount: 7, reservedCount: 1, imageUrl: "/demo/kettle.webp" } });
    await tx.coupon.create({ data: { id: idFor("coupon"), code: idFor("coupon"), discountType: "FIXED", discountValue: 100, currentUses: 1 } });
    await tx.checkoutAttempt.create({ data: { id: attemptId, userId, couponId: idFor("coupon"), quoteHash: "fixture", snapshot: '{"total":1150}', currency: "usd", totalAmount: 1150, createdAt: timestamp } });
    await tx.stockReservation.create({ data: { attemptId, productId, quantity: 1, expiresAt: timestamp } });
    await tx.order.create({ data: { id: orderId, userId, customerEmail: `${id}@example.test`, totalAmount: 1150, subtotalAmount: 1250, discountAmount: 100, couponId: idFor("coupon"),
      items: { create: { productId, quantity: 1, priceAtPurchase: 1250 } } } });
    await writeOperations(tx, id);
  }, { isolationLevel: "Serializable" });

  // A rejected duplicate must also roll back the preceding stock write.
  await assert.rejects(db.$transaction(async tx => {
    await tx.product.update({ where: { id: fixtureId(id)("product") }, data: { inventoryCount: { increment: 1 } } });
    await tx.returnRestock.create({ data: restockRow(id) });
  }, { isolationLevel: "Serializable" }), { code: "P2002" });
}

async function operationSnapshot(db, id, order) {
  const key = fixtureId(id);
  const owner = await db.user.findUniqueOrThrow({ where: { id: key("owner") } });
  const reviewer = await db.user.findUniqueOrThrow({ where: { id: key("reviewer") } });
  assert.equal(owner.role, "ADMIN");
  assert.equal(owner.staffRole, "OWNER");
  assert.equal(owner.staffDisabledAt, null);
  assert.equal(owner.staffMustChangePassword, false);
  assert.equal(reviewer.role, "ADMIN");
  assert.equal(reviewer.staffRole, "FINANCE");
  assert.equal(reviewer.staffVersion, 2);
  assert.equal(reviewer.staffDisabledAt, null);
  assert.equal(reviewer.staffMustChangePassword, false);
  assert.equal(await db.user.count({ where: { id: reviewer.id, staffVersion: 1 } }), 0);
  assert.deepEqual(reviewer.updatedAt, invalidatedAt);
  assert.equal(await staffAllowed(db, owner.id, "staff.write"), true);
  assert.equal(await staffAllowed(db, reviewer.id, "refunds.approve"), true);
  assert.equal(await staffAllowed(db, reviewer.id, "staff.write"), false);
  assert.equal(await staffAllowed(db, order.userId, "orders.read"), false);
  assert.equal(await db.user.count({ where: { id: order.userId, role: "CUSTOMER", updatedAt: timestamp } }), 0);
  assert.equal(await db.user.count({ where: { id: order.userId, role: "CUSTOMER", updatedAt: invalidatedAt } }), 1);
  assert.deepEqual(order.user.identityTokens[0].expiresAt, expiresAt);

  const guest = await db.order.findUniqueOrThrow({ where: { id: key("guest") },
    include: { items: true, recoveryToken: true, refunds: { orderBy: { id: "asc" } } } });
  const guestAttempt = await db.checkoutAttempt.findUniqueOrThrow({ where: { id: key("guest-attempt") } });
  assert.equal(guest.customerEmail, order.customerEmail);
  assert.equal(guest.userId, null);
  assert.equal(guestAttempt.userId, null);
  assert.equal(await db.order.count({ where: { id: guest.id, userId: order.userId } }), 0);
  assert.equal(await db.order.count({ where: { id: guest.id, userId: null, paymentIntentId: guestAttempt.paymentIntentId } }), 1);
  assert.deepEqual(guest.recoveryToken, { digest: key("unusable-guest-digest"), orderId: guest.id, expiresAt });
  assert.equal(guestAttempt.status, "PAID");
  assert.equal(guest.paymentStatus, "PAID");
  assert.equal(guest.fulfillmentStatus, "DELIVERED");
  assert.deepEqual(guest.deliveredAt, invalidatedAt);
  assert.equal(guestAttempt.totalAmount, 2500);
  assert.equal(guest.totalAmount, guestAttempt.totalAmount);
  assert.equal(guest.items[0].priceAtPurchase * guest.items[0].quantity, guest.totalAmount);
  assert.deepEqual(guest.refunds.map(row => [row.status, row.amount]), [["SUCCEEDED", 250], ["FAILED", 1000], ["PENDING", 500]]);
  for (const refund of guest.refunds) {
    assert.equal(Number.isSafeInteger(refund.amount), true);
    assert.equal(refund.currency, guestAttempt.currency);
    assert.equal(refund.source, "SHOP");
    assert.equal(refund.reason, "RETURN");
    assert.equal(refund.paymentIntentId, guestAttempt.paymentIntentId);
    assert.equal(refund.requestedBy, owner.id);
    assert.equal(refund.approvedBy, refund.status === "FAILED" ? null : reviewer.id);
  }
  const [confirmed, , pending] = guest.refunds;
  assert.deepEqual(confirmed.confirmedAt, invalidatedAt);
  assert.deepEqual(confirmed.approvedAt, timestamp);
  assert.equal(confirmed.providerRefundId, key("provider-refund"));
  assert.equal(pending.confirmedAt, null);
  assert.deepEqual(pending.approvedAt, invalidatedAt);
  const committed = await db.refund.aggregate({ where: { orderId: guest.id, status: { in: ["REQUESTED", "PENDING", "SUCCEEDED"] } }, _sum: { amount: true } });
  assert.equal(committed._sum.amount, 750);

  const returns = await db.returnRequest.findMany({ where: { orderId: guest.id },
    include: { items: { include: { restock: true } }, events: true } });
  assert.equal(returns.length, 1);
  const [request] = returns;
  assert.equal(request.status, "INSPECTED");
  assert.deepEqual(request.updatedAt, invalidatedAt);
  assert.equal(request.items.length, 1);
  const [item] = request.items;
  assert.equal(item.orderItemId, guest.items[0].id);
  assert.equal(item.quantity, guest.items[0].quantity);
  assert.equal(item.received, 1);
  assert.equal(item.disposition, "RESELLABLE");
  assert.deepEqual(item.restock, restockRow(id));
  assert.equal(await db.returnRestock.count({ where: { returnItemId: item.id } }), 1);
  assert.deepEqual(request.events, [{ id: key("return-event"), returnId: request.id, actorId: owner.id,
    action: "STOCK_RESTORED", reason: null, createdAt: invalidatedAt }]);

  const product = order.items[0].product;
  const moves = await db.inventoryMovement.findMany({ where: { productId: product.id }, orderBy: { id: "asc" } });
  assert.deepEqual(moves.map(row => [row.type, row.availableDelta, row.reservedDelta]), [["OPENING", 8, 0], ["RESERVE", -1, 1], ["RETURN", 1, 0]]);
  assert.equal(moves[1].reference, key("attempt"));
  assert.equal(moves[2].reference, item.id);
  assert.equal(moves[2].actorId, owner.id);
  assert.equal(moves[2].reason, restockReason);
  assert.deepEqual(moves[2].createdAt, invalidatedAt);
  assert.equal(product.inventoryCount, moves.reduce((sum, row) => sum + row.availableDelta, 0));
  assert.equal(product.reservedCount, moves.reduce((sum, row) => sum + row.reservedDelta, 0));

  const expectedAudits = auditRows(id);
  const audits = await db.auditLog.findMany({ where: { userId: { in: [owner.id, reviewer.id, order.userId] } }, orderBy: { id: "asc" } });
  assert.deepEqual(audits, expectedAudits);
  return { owner, reviewer, guest, guestAttempt, returns, moves, audits, committed };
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
  return { order, attempt, operations: await operationSnapshot(db, id, order) };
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
    console.log(`${provider}: Prisma 6 → 7 → 6 passed. Both write sets, staff/customer sessions, guest recovery, refunds, returns, restocking, inventory and full audit records verified. Historical migration checksums match.`);
  } finally { rmSync(directory, { recursive: true, force: true }); }
}

main().catch(error => { console.error(error.name, error.code ?? "rollback verification failed"); process.exitCode = 1; });
