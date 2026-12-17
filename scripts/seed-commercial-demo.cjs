const { execFileSync } = require("node:child_process");
const { closeSync, existsSync, lstatSync, openSync } = require("node:fs");
const { resolve } = require("node:path");
const { PrismaClient } = require("../src/generated/prisma/client.ts");
const { createDatabaseAdapter } = require("./prisma-adapter.cjs");
const bcrypt = require("bcryptjs");
const { randomUUID } = require("node:crypto");
const { authorizeStaff } = require("./staff-activation.cjs");
const { credentialsPath, readCredentials, writeCredentials, password } = require("./local-demo-secrets.cjs");
const { DatabaseSync } = require("node:sqlite");
const { applyIdentityMigration, applyCommerceMigrations } = require("./dev-database.cjs");
const catalog = require("./demo-catalog.cjs");

const india = process.env.SHOP_ENV === "india-demo";
const variant = india ? "india-demo" : "commercial-demo";
const dbFile = resolve(__dirname, `../prisma/${variant}.db`);
const identity = [
  ["administrator", "Demo Administrator", "ADMIN"],
  ["new", "Avery Lane", "CUSTOMER"],
  ["returning", "Jordan Reed", "CUSTOMER"],
  ["frequent", "Morgan Hayes", "CUSTOMER"],
  ["wishlist", "Casey Brooks", "CUSTOMER"],
  ["pending", "Riley Park", "CUSTOMER"],
  ["access-check", "Taylor Ellis", "CUSTOMER"],
];
const demoStaff = [["catalog", "CATALOG"], ["fulfillment", "FULFILLMENT"], ["support", "SUPPORT"], ["finance", "FINANCE"], ["analyst", "ANALYST"]];
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-");

async function main() {
  if (process.env.NODE_ENV !== "development" || process.env.SHOP_ENV !== variant ||
      process.env.SHOP_DISABLE_PAYMENTS !== "1" || process.env.DATABASE_URL !== `file:./${variant}.db`) {
    throw new Error("Run demo provisioning using npm run demo.");
  }
  const fresh = !existsSync(dbFile);
  if (fresh) {
    closeSync(openSync(dbFile, "wx", 0o600));
    execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "db", "push", "--config", "prisma7.config.ts"], { stdio: "inherit" });
  }
  if (!lstatSync(dbFile).isFile()) throw new Error("The demo database must be a regular local file.");
  const database = new DatabaseSync(dbFile);
  try { applyIdentityMigration(database); applyCommerceMigrations(database); } finally { database.close(); }
  const path = credentialsPath(`${variant}.json`);
  const saved = existsSync(path) ? readCredentials(path) : Object.fromEntries(identity.map(([key]) =>
    [key, { email: `shop-demo-${key}@example.test`, password: password() }]));
  if (!existsSync(path)) writeCredentials(path, saved);

  const prisma = new PrismaClient({ adapter: createDatabaseAdapter(`file:${dbFile}`) });
  try {
    const hashes = await Promise.all(identity.map(async ([key]) => {
      const existing = await prisma.user.findUnique({ where: { id: `demo-${key}` }, select: { id: true } });
      return existing ? null : bcrypt.hash(saved[key].password, 12);
    }));
    const staffPath = credentialsPath(`${variant}-staff.json`);
    const staffSecrets = existsSync(staffPath) ? readCredentials(staffPath) : Object.fromEntries(demoStaff.map(([key]) =>
      [key, { email: `shop-demo-${key}@example.test`, password: password() }]));
    if (!existsSync(staffPath)) writeCredentials(staffPath, staffSecrets);
    const newStaff = [];
    for (const [key, staffRole] of demoStaff) {
      const id = `demo-staff-${key}`;
      if (await prisma.user.findUnique({ where: { id }, select: { id: true } })) continue;
      newStaff.push({ id, role: "ADMIN", staffRole, name: `Demo ${key}`, email: staffSecrets[key].email,
        passwordHash: await bcrypt.hash(staffSecrets[key].password, 12) });
    }
    await prisma.$transaction(async (tx) => {
      for (const staff of newStaff) await tx.user.upsert({ where: { id: staff.id }, update: {}, create: staff });
      for (const [i, [key, name, role]] of identity.entries()) {
        if (hashes[i]) await tx.user.upsert({ where: { id: `demo-${key}` }, update: {},
          create: { id: `demo-${key}`, email: saved[key].email, name, role, staffRole: role === "ADMIN" ? "OWNER" : null, passwordHash: hashes[i] } });
      }
      const products = [];
      for (const [name, key, categoryDescription, entries] of catalog) {
        const category = await tx.category.upsert({ where: { slug: key }, update: {},
          create: { slug: key, name, description: categoryDescription } });
        for (const [i, [title, priceInCents, details, image]] of entries.entries()) {
          const key = `demo-${slug(title)}`;
          if (image) await tx.product.updateMany({
            where: { slug: key, title, categoryId: category.id, description: `${details} ${categoryDescription}`,
              imageUrl: "/demo/image-unavailable.webp" },
            data: { imageUrl: `/demo/${image}.webp` },
          });
          const product = await tx.product.upsert({ where: { slug: key }, update: {},
            create: { slug: key, categoryId: category.id, title, priceInCents, isActive: !india,
              description: `${details} ${categoryDescription}`,
              specifications: JSON.stringify({ Collection: name, Notes: details }),
              imageUrl: image ? `/demo/${image}.webp` : "/demo/image-unavailable.webp",
              inventoryCount: [18, 32, 11, 24, 4, 0, 16][i],
              compareAtCents: i === 2 ? priceInCents + 1400 : null,
              isFeatured: i === 0,
            } });
          if (!await tx.inventoryMovement.findFirst({ where: { productId: product.id }, select: { id: true } })) {
            await tx.inventoryMovement.create({ data: { id: `opening:${product.id}`, productId: product.id, type: "OPENING",
              availableDelta: product.inventoryCount, reservedDelta: product.reservedCount, reason: "Synthetic demo stock balance" } });
          }
          products.push(product);
        }
      }
      await tx.coupon.upsert({ where: { code: "DEMO5" }, update: {},
        create: { code: "DEMO5", discountType: "FIXED", discountValue: 500, maxUses: 20, isActive: !india } });
      await tx.wishlistItem.upsert({ where: { userId_productId: { userId: "demo-wishlist", productId: products[0].id } },
        update: {}, create: { userId: "demo-wishlist", productId: products[0].id } });
      const samples = [
        ["returning", "DELIVERED", "PAID"], ["returning", "SHIPPED", "PAID"],
        ["frequent", "PROCESSING", "PAID"], ["frequent", "DELIVERED", "PAID"],
        ["frequent", "UNFULFILLED", "PAID"], ["pending", "UNFULFILLED", "PENDING"],
        ["pending", "CANCELLED", "FAILED"], ["access-check", "DELIVERED", "PAID"],
        ["frequent", "DELIVERED", "PAID"], ["frequent", "PROCESSING", "PAID"],
      ];
      for (const [i, [customer, fulfillmentStatus, paymentStatus]] of samples.entries()) {
        const product = products[(i * 7) % products.length];
        const amount = product.priceInCents;
        const orderNumber = `DEMO-${String(i + 1).padStart(3, "0")}`;
        const order = await tx.order.upsert({ where: { orderNumber }, update: {}, create: {
          orderNumber, userId: `demo-${customer}`, customerEmail: saved[customer].email,
          fulfillmentStatus, paymentStatus, subtotalAmount: amount, totalAmount: amount,
          internalNotes: "Synthetic commercial demo order. No funds were collected.",
          items: { create: { productId: product.id, quantity: 1, priceAtPurchase: amount } },
        } });
        if (order.paymentStatus !== "PAID") continue;
        if (i === 1 || i === 2) {
          const id = `demo-refund-${i}`;
          if (order.totalAmount > 300) await tx.refund.upsert({ where: { id }, update: {}, create: {
            id, orderId: order.id, requestKey: id, source: "DEMO", reason: "RETURN", amount: 300, currency: "usd",
            status: i === 1 ? "SUCCEEDED" : "PENDING", requestedBy: "demo-administrator", approvedBy: "demo-administrator",
            confirmedAt: i === 1 ? order.createdAt : null,
          } });
        }
        if ([3, 7].includes(i) && order.fulfillmentStatus === "DELIVERED") {
          const item = await tx.orderItem.findFirst({ where: { orderId: order.id, quantity: { gte: 1 } } });
          const id = `demo-return-${i}`;
          if (item) await tx.returnRequest.upsert({ where: { id }, update: {}, create: {
            id, orderId: order.id, requestKey: id, status: i === 3 ? "REQUESTED" : "APPROVED",
            reason: "WRONG_ITEM", comment: "Synthetic demonstration return.",
            items: { create: { orderItemId: item.id, quantity: 1 } },
          } });
        }
        if (i === 1 && ["SHIPPED", "DELIVERED"].includes(order.fulfillmentStatus)) {
          await tx.fulfillmentEvent.upsert({ where: { id: "demo-fulfillment-1" }, update: {}, create: {
            id: "demo-fulfillment-1", orderId: order.id, actorId: "demo-administrator", previous: "READY_TO_SHIP",
            status: "SHIPPED", carrier: "UPS", tracking: "DEMO-SHIP-001", createdAt: order.createdAt,
          } });
        }
      }
      if (india) await require("./seed-india-demo.cjs")(tx, products);
      await tx.auditLog.upsert({ where: { id: "commercial-demo-fixtures-v7" }, update: {}, create: {
        id: "commercial-demo-fixtures-v7", action: "CATALOG_DEMO_FIXTURES_READY",
      } });
      await tx.paymentReconciliation.upsert({ where: { paymentIntentId: "pi_demo_reconciliation" }, update: {}, create: {
        paymentIntentId: "pi_demo_reconciliation", eventId: "evt_demo_only", reason: "SYNTHETIC_AMOUNT_MISMATCH",
        expectedAmount: 1200, receivedAmount: 1000, currency: "usd",
      } });
    }, { timeout: 15000 });
    if (india && fresh) await require("./seed-india-orders.cjs")();
    const activate = await prisma.user.findMany({ where: { role: "ADMIN", staffDisabledAt: null,
      id: { in: ["demo-administrator", ...demoStaff.map(([key]) => `demo-staff-${key}`)] }, staffAuthenticator: null },
      select: { id: true, email: true, staffRole: true, staffVersion: true } });
    if (activate.length) {
      const codes = {};
      for (const staff of activate) codes[staff.email] = await authorizeStaff(prisma, staff);
      const activationPath = credentialsPath(`${variant}-activation-${randomUUID()}.json`);
      writeCredentials(activationPath, codes);
      console.log(`Demo activation codes (owner-only, 15 minutes): ${activationPath}`);
    }
    console.log(`Demo credentials (owner-only): ${path}`);
    console.log(`Demo staff credentials (owner-only): ${staffPath}`);
  } finally { await prisma.$disconnect(); }
}

main().catch(() => {
  console.error("Demo provisioning failed. Check the isolated SQLite database and protected credential directory.");
  process.exitCode = 1;
});
