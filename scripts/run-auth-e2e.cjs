const { spawnSync } = require("node:child_process");
const { createHash, randomBytes } = require("node:crypto");
const { mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const bcrypt = require("bcryptjs");
const { PrismaClient } = require("../src/generated/prisma/client.ts");
const { createDatabaseAdapter } = require("./prisma-adapter.cjs");

const directory = mkdtempSync(join(tmpdir(), "shop-auth-e2e-"));
const databaseFile = join(directory, "auth.db");
const origin = "http://127.0.0.1:38547";
const adminEmail = "shop-admin@example.test";
const adminPassword = randomBytes(24).toString("hex");
const staffOwnerEmail = "shop-staff-owner@example.test";
const staffOwnerPassword = randomBytes(24).toString("hex");
const env = {
  ...process.env,
  NODE_ENV: "production",
  SHOP_ENV: "browser-fixture",
  SHOP_DISABLE_PAYMENTS: "0",
  NEXT_PUBLIC_SHOP_DISABLE_PAYMENTS: "0",
  SHOP_ENABLE_STRIPE_TEST_REFUNDS: "0",
  SHOP_MAIL_TRANSPORT: "disabled",
  DATABASE_URL: `file:${databaseFile}`,
  AUTH_SECRET: randomBytes(32).toString("hex"),
  STRIPE_SECRET_KEY: "sk_test_browser_fixture",
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_test_browser_fixture",
  STRIPE_WEBHOOK_SECRET: "whsec_browser_fixture",
  NEXT_PUBLIC_APP_URL: origin,
  SENTRY_DSN: "",
  NEXT_PUBLIC_SENTRY_DSN: "",
  SENTRY_AUTH_TOKEN: "",
  NEXT_TELEMETRY_DISABLED: "1",
  SHOP_E2E_ORIGIN: origin,
  SHOP_E2E_FINANCE_EMAIL: "finance-browser@example.test",
  SHOP_E2E_FINANCE_PASSWORD: randomBytes(24).toString("hex"),
  SHOP_E2E_MANAGER_EMAIL: "manager-browser@example.test",
  SHOP_E2E_MANAGER_PASSWORD: randomBytes(24).toString("hex"),
  SHOP_E2E_RESET_TOKEN: randomBytes(32).toString("base64url"),
  SHOP_E2E_ADMIN_EMAIL: adminEmail,
  SHOP_E2E_ADMIN_PASSWORD: adminPassword,
  SHOP_E2E_STAFF_OWNER_EMAIL: staffOwnerEmail,
  SHOP_E2E_STAFF_OWNER_PASSWORD: staffOwnerPassword,
};

function run(args, options = {}) {
  const result = spawnSync(process.execPath, args, { env, stdio: "inherit", ...options });
  if (result.status !== 0) throw new Error(`Fixture step failed: ${args[0]}`);
}

async function main() {
  writeFileSync(databaseFile, "", { flag: "wx" });
  run(["node_modules/prisma/build/index.js", "db", "push", "--config", "prisma7.config.ts"]);
  run(["scripts/provision-admin.cjs", adminEmail], {
    input: `${adminPassword}\n`,
    stdio: ["pipe", "inherit", "inherit"],
  });

  run(["scripts/provision-admin.cjs", staffOwnerEmail], {
    input: `${staffOwnerPassword}\n`,
    stdio: ["pipe", "inherit", "inherit"],
  });

  const prisma = new PrismaClient({ adapter: createDatabaseAdapter(env.DATABASE_URL) });
  try {
    const category = await prisma.category.create({ data: { name: "Fixture category", slug: "fixture-category" } });
    await prisma.product.createMany({
      data: [
        { title: "Fixture Archive Item", slug: "fixture-archive", description: "A test archive item." },
        { title: "Fixture Category Item", slug: "fixture-category-item", description: "A category and wishlist fixture." },
        { title: "Fixture Cart Item", slug: "fixture-cart", description: "A test cart item." },
        { title: "Fixture Reserved Item", slug: "fixture-reserved", description: "A reserved fixture." },
      ].map((product) => ({
        ...product, priceInCents: 1200, inventoryCount: product.slug === "fixture-reserved" ? 0 : 3,
        categoryId: product.slug === "fixture-category-item" ? category.id : null, imageUrl: "https://example.invalid/item.jpg",
      })),
    });
    const reservedProduct = await prisma.product.findUniqueOrThrow({ where: { slug: "fixture-reserved" } });
    await prisma.$transaction(async (tx) => {
      await tx.checkoutAttempt.create({
        data: { id: "browser-stock-hold", quoteHash: "fixture", snapshot: "{}", totalAmount: 1200,
          currency: "usd", reservationExpiresAt: new Date(Date.now() + 600_000) },
      });
      await tx.product.update({ where: { id: reservedProduct.id }, data: { reservedCount: 1 } });
      await tx.stockReservation.create({ data: { attemptId: "browser-stock-hold", productId: reservedProduct.id,
        quantity: 1, expiresAt: new Date(Date.now() + 600_000) } });
    });
    await prisma.coupon.create({
      data: { code: "BROWSER5", discountType: "FIXED", discountValue: 500 },
    });
    const owner = await prisma.user.create({
      data: { email: "order-owner@example.test", role: "CUSTOMER", passwordHash: await bcrypt.hash("fixture-owner-browser-password", 12) },
    });
    await prisma.user.create({ data: {
      email: env.SHOP_E2E_FINANCE_EMAIL, role: "ADMIN", staffRole: "FINANCE",
      passwordHash: await bcrypt.hash(env.SHOP_E2E_FINANCE_PASSWORD, 12),
    } });
    await prisma.user.create({ data: {
      email: env.SHOP_E2E_MANAGER_EMAIL, role: "ADMIN", staffRole: "MANAGER",
      passwordHash: await bcrypt.hash(env.SHOP_E2E_MANAGER_PASSWORD, 12),
    } });
    const recoveryUser = await prisma.user.create({ data: {
      email: "recovery-browser@example.test", role: "CUSTOMER",
      passwordHash: await bcrypt.hash("fixture-old-browser-password", 12),
    } });
    await prisma.identityToken.create({ data: {
      userId: recoveryUser.id, purpose: "RESET", target: recoveryUser.email,
      digest: createHash("sha256").update(env.SHOP_E2E_RESET_TOKEN).digest("hex"),
      issuedAt: new Date(), expiresAt: new Date(Date.now() + 600_000),
    } });
    await prisma.order.createMany({ data: [
      {
        id: "private-owner-order", orderNumber: "OWNER-ONLY", userId: owner.id,
        customerEmail: "shop-customer@example.test", customerName: "Private Fixture Recipient",
        shippingAddress: "Private Fixture Address", totalAmount: 1200, paymentStatus: "PAID",
        paymentIntentId: "pi_private_owner_fixture",
      },
      {
        id: "unclaimed-legacy-order", orderNumber: "UNCLAIMED-LEGACY",
        customerEmail: owner.email, totalAmount: 1200, paymentStatus: "PAID",
      },
    ] });
    const item = await prisma.product.findUniqueOrThrow({ where: { slug: "fixture-cart" } });
    for (const [id, orderNumber, status] of [
      ["fixture-return-order", "RETURN-BROWSER", "DELIVERED"],
      ["fixture-ship-order", "SHIP-BROWSER", "UNFULFILLED"],
    ]) {
      const paymentIntentId = `pi_${id}`;
      await prisma.checkoutAttempt.create({ data: { id, paymentIntentId, quoteHash: "fixture", snapshot: "{}", currency: "usd",
        totalAmount: 1200, status: "PAID" } });
      await prisma.order.create({ data: { id, orderNumber, userId: owner.id, customerEmail: owner.email, fulfillmentStatus: status,
        paymentStatus: "PAID", paymentIntentId, totalAmount: 1200,
        items: { create: { productId: item.id, priceAtPurchase: 1200, quantity: 1 } } } });
    }
    await prisma.paymentReconciliation.create({ data: { paymentIntentId: "pi_browser_case", eventId: "evt_browser_case",
      reason: "BROWSER_REVIEW_FIXTURE", currency: "usd", receivedAmount: 100 } });

  } finally {
    await prisma.$disconnect();
  }

  run(["node_modules/next/dist/bin/next", "build", "--turbopack"]);
  run(["node_modules/@playwright/test/cli.js", "test", ...process.argv.slice(2)]);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => rmSync(directory, { recursive: true, force: true }));
