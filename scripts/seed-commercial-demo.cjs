const { execFileSync } = require("node:child_process");
const { closeSync, existsSync, lstatSync, openSync } = require("node:fs");
const { resolve } = require("node:path");
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");
const { credentialsPath, readCredentials, writeCredentials, password } = require("./local-demo-secrets.cjs");
const { DatabaseSync } = require("node:sqlite");
const { applyIdentityMigration, applyCommerceMigrations } = require("./dev-database.cjs");
const catalog = require("./demo-catalog.cjs");

const dbFile = resolve(__dirname, "../prisma/commercial-demo.db");
const identity = [
  ["administrator", "Demo Administrator", "ADMIN"],
  ["new", "Avery Lane", "CUSTOMER"],
  ["returning", "Jordan Reed", "CUSTOMER"],
  ["frequent", "Morgan Hayes", "CUSTOMER"],
  ["wishlist", "Casey Brooks", "CUSTOMER"],
  ["pending", "Riley Park", "CUSTOMER"],
  ["access-check", "Taylor Ellis", "CUSTOMER"],
];
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-");

async function main() {
  if (process.env.NODE_ENV !== "development" || process.env.SHOP_ENV !== "commercial-demo" ||
      process.env.SHOP_DISABLE_PAYMENTS !== "1" || process.env.DATABASE_URL !== "file:./commercial-demo.db") {
    throw new Error("Run demo provisioning using npm run demo.");
  }
  if (!existsSync(dbFile)) {
    closeSync(openSync(dbFile, "wx", 0o600));
    execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "db", "push", "--skip-generate"], { stdio: "inherit" });
  }
  if (!lstatSync(dbFile).isFile()) throw new Error("The demo database must be a regular local file.");
  const database = new DatabaseSync(dbFile);
  try { applyIdentityMigration(database); applyCommerceMigrations(database); } finally { database.close(); }
  const path = credentialsPath("commercial-demo.json");
  const saved = existsSync(path) ? readCredentials(path) : Object.fromEntries(identity.map(([key]) =>
    [key, { email: `shop-demo-${key}@example.test`, password: password() }]));
  if (!existsSync(path)) writeCredentials(path, saved);

  const prisma = new PrismaClient({ datasourceUrl: `file:${dbFile}` });
  try {
    const hashes = await Promise.all(identity.map(async ([key]) => {
      const existing = await prisma.user.findUnique({ where: { id: `demo-${key}` }, select: { id: true } });
      return existing ? null : bcrypt.hash(saved[key].password, 12);
    }));
    await prisma.$transaction(async (tx) => {
      for (const [i, [key, name, role]] of identity.entries()) {
        if (hashes[i]) await tx.user.upsert({ where: { id: `demo-${key}` }, update: {},
          create: { id: `demo-${key}`, email: saved[key].email, name, role, passwordHash: hashes[i] } });
      }
      const products = [];
      for (const [name, key, categoryDescription, entries] of catalog) {
        const category = await tx.category.upsert({ where: { slug: key }, update: {},
          create: { slug: key, name, description: categoryDescription } });
        for (const [i, [title, priceInCents, details, image]] of entries.entries()) {
          const key = `demo-${slug(title)}`;
          if (image) await tx.product.updateMany({
            where: { slug: key, imageUrl: "/demo/image-unavailable.webp" },
            data: { imageUrl: `/demo/${image}.webp` },
          });
          products.push(await tx.product.upsert({ where: { slug: key }, update: {},
            create: { slug: key, categoryId: category.id, title, priceInCents,
              description: `${details} ${categoryDescription}`,
              specifications: JSON.stringify({ Collection: name, Notes: details }),
              imageUrl: image ? `/demo/${image}.webp` : "/demo/image-unavailable.webp",
              inventoryCount: [18, 32, 11, 24, 4, 0, 16][i],
              compareAtCents: i === 2 ? priceInCents + 1400 : null,
              isFeatured: i === 0,
            } }));
        }
      }
      await tx.coupon.upsert({ where: { code: "DEMO5" }, update: {},
        create: { code: "DEMO5", discountType: "FIXED", discountValue: 500, maxUses: 20 } });
      await tx.wishlistItem.upsert({ where: { userId_productId: { userId: "demo-wishlist", productId: products[0].id } },
        update: {}, create: { userId: "demo-wishlist", productId: products[0].id } });
      const samples = [
        ["returning", "DELIVERED", "PAID"], ["returning", "SHIPPED", "PAID"],
        ["frequent", "PROCESSING", "PAID"], ["frequent", "DELIVERED", "PAID"],
        ["frequent", "UNFULFILLED", "PAID"], ["pending", "UNFULFILLED", "PENDING"],
        ["pending", "CANCELLED", "FAILED"], ["access-check", "DELIVERED", "PAID"],
      ];
      for (const [i, [customer, fulfillmentStatus, paymentStatus]] of samples.entries()) {
        const product = products[i * 7];
        const amount = product.priceInCents;
        const orderNumber = `DEMO-${String(i + 1).padStart(3, "0")}`;
        await tx.order.upsert({ where: { orderNumber }, update: {}, create: {
          orderNumber, userId: `demo-${customer}`, customerEmail: saved[customer].email,
          fulfillmentStatus, paymentStatus, subtotalAmount: amount, totalAmount: amount,
          internalNotes: "Synthetic commercial demo order. No funds were collected.",
          items: { create: { productId: product.id, quantity: 1, priceAtPurchase: amount } },
        } });
      }
    }, { timeout: 15000 });
    console.log(`Demo credentials (owner-only): ${path}`);
  } finally { await prisma.$disconnect(); }
}

main().catch(() => {
  console.error("Demo provisioning failed. Check the isolated SQLite database and protected credential directory.");
  process.exitCode = 1;
});
