const { spawnSync } = require("node:child_process");
const { createHash, randomBytes } = require("node:crypto");
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const bcrypt = require("bcryptjs");
const { PrismaClient } = require("../src/generated/prisma/client.ts");
const { createDatabaseAdapter } = require("./prisma-adapter.cjs");

const { newMfaSeed, sealSeed } = require("../src/lib/staff-mfa-crypto.ts");
const { authorizeStaff } = require("./staff-activation.cjs");

const directory = mkdtempSync(join(tmpdir(), "shop-auth-e2e-"));
const databaseFile = join(directory, "auth.db");
const origin = "http://127.0.0.1:38547";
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
  SHOP_E2E_RESET_TOKEN: randomBytes(32).toString("base64url"),
  SHOP_MFA_ACTIVE_KEY: "fixture",
  SHOP_MFA_KEYS: JSON.stringify({ fixture: randomBytes(32).toString("base64") }),
};

function run(args, options = {}) {
  const result = spawnSync(process.execPath, args, { env, stdio: "inherit", ...options });
  if (result.status !== 0) throw new Error(`Fixture step failed: ${args[0]}`);
}

async function main() {
  writeFileSync(databaseFile, "", { flag: "wx" });
  run(["node_modules/prisma/build/index.js", "db", "push", "--config", "prisma7.config.ts"]);
  const prisma = new PrismaClient({ adapter: createDatabaseAdapter(env.DATABASE_URL) });
  try {
    process.env.SHOP_MFA_ACTIVE_KEY = env.SHOP_MFA_ACTIVE_KEY;
    process.env.SHOP_MFA_KEYS = env.SHOP_MFA_KEYS;
    const source = readFileSync("tests/auth.e2e.ts", "utf8");
    const identities = {};
    for (const test of source.matchAll(/^test\("([^"]+)"[\s\S]*?(?=^test\(|(?![\s\S]))/gm)) {
      const roles = new Set([...test[0].matchAll(/(?:staffFixture\(|signInStaff\(page, )"(OWNER|OWNER_SECOND|FINANCE|MANAGER|ACTIVATE)"/g)].map(match => match[1]));
      for (const role of roles) {
        const kind = role === "ACTIVATE" || role === "OWNER_SECOND" ? "OWNER" : role;
        const email = `fixture-${randomBytes(8).toString("hex")}@example.test`;
        const password = randomBytes(24).toString("base64url");
        const user = await prisma.user.create({ data: { email, role: "ADMIN", staffRole: kind,
          passwordHash: await bcrypt.hash(password, 4) } });
        if (role === "ACTIVATE") {
          identities[`${test[1]}:${role}`] = { email, password, activation: await authorizeStaff(prisma, user) };
        } else {
          const seed = newMfaSeed();
          await prisma.staffAuthenticator.create({ data: { userId: user.id,
            secret: sealSeed(seed, user.id, "authenticator"), lastStep: -1 } });
          identities[`${test[1]}:${role}`] = { email, password, seed };
        }
      }
    }
    env.SHOP_E2E_STAFF = JSON.stringify(identities);
    const category = await prisma.category.create({ data: { name: "Fixture category", slug: "fixture-category" } });
    await prisma.product.createMany({
      data: [
        { title: "Fixture Archive Item", slug: "fixture-archive", description: "A test archive item." },
        { title: "Fixture Category Item", slug: "fixture-category-item", description: "A category and wishlist fixture.",
          galleryUrls: JSON.stringify(["/demo/umbrella.webp", "https://example.invalid/unsanctioned.jpg", "/demo/backpack.webp"]) },
        { title: "Fixture Cart Item", slug: "fixture-cart", description: "A test cart item." },
        { title: "Fixture Reserved Item", slug: "fixture-reserved", description: "A reserved fixture." },
      ].map((product) => ({
        ...product, priceInCents: 1200, inventoryCount: product.slug === "fixture-reserved" ? 0 : 3,
        categoryId: product.slug === "fixture-category-item" ? category.id : null,
        imageUrl: ({ "fixture-category-item": "/demo/umbrella.webp", "fixture-cart": "/demo/backpack.webp",
          "fixture-archive": "/demo/vase.webp", "fixture-reserved": "/demo/headphones.webp" })[product.slug] ?? "https://example.invalid/item.jpg",
        isFeatured: ["fixture-cart", "fixture-archive", "fixture-reserved"].includes(product.slug),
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
