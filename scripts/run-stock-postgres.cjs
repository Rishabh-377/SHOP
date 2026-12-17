const { spawnSync } = require("node:child_process");
const { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } = require("node:fs");
const { randomBytes } = require("node:crypto");
const { join, resolve } = require("node:path");
const { tmpdir } = require("node:os");

const url = new URL(process.env.SHOP_STOCK_POSTGRES_URL);
if (!["postgresql:", "postgres:"].includes(url.protocol) ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    !/^\/shop_phase5c_[a-z0-9_]+$/.test(url.pathname)) {
  throw new Error("Use a disposable loopback PostgreSQL database named shop_phase5c_<name>.");
}
url.searchParams.set("schema", `stock_${randomBytes(8).toString("hex")}`);

const directory = mkdtempSync(join(tmpdir(), "shop-stock-postgres-"));
const schema = join(directory, "schema.prisma");
const client = join(directory, "client", "client.ts");
const config = join(directory, "prisma7.config.ts");
const migrationDirectory = join(directory, "migrations");
const deferred = ["20261208010000_stock_reservations", "20261209010000_customer_identity", "20261209020000_refunds", "20261209030000_returns", "20261209040000_fulfillment", "20261209050000_operations", "20261209060000_staff", "20261209070000_inventory_ledger", "20261209080000_merchant_settings", "20261211010000_privileged_authentication", "20261211020000_staff_replacement_origin", "20261211030000_indian_currency", "20261211040000_indian_configuration", "20261211050000_indian_documents", "20261213010000_payment_provider", "20261216010000_payment_recovery", "20261216020000_storefront_brand"];

function run(args, input) {
  const result = spawnSync(process.execPath, args, {
    env: {
      ...process.env, DATABASE_URL: url.href, SHOP_PHASE5C_POSTGRES_URL: url.href,
      SHOP_PHASE5C_POSTGRES_CLIENT: client, STRIPE_SECRET_KEY: "sk_test_postgres_fixture",
      STRIPE_WEBHOOK_SECRET: "whsec_postgres_fixture",
    },
    input, stdio: [input ? "pipe" : "ignore", "inherit", "inherit"],
  });
  if (result.status !== 0) throw new Error(`Failed: ${args.slice(0, 3).join(" ")}`);
}

try {
  symlinkSync(resolve("node_modules"), join(directory, "node_modules"), "dir");
  mkdirSync(migrationDirectory);
  writeFileSync(schema, readFileSync("prisma/schema.postgresql.prisma", "utf8")
    .replace("../src/generated/prisma", "./client"));
  writeFileSync(config, `import { defineConfig } from "prisma/config";
    export default defineConfig({ schema: "./schema.prisma", migrations: { path: "./migrations" },
      datasource: { url: process.env.DATABASE_URL } });`);
  const entries = readdirSync("prisma/migrations");
  for (const entry of entries.filter((name) => !deferred.includes(name))) {
    cpSync(join("prisma/migrations", entry), join(migrationDirectory, entry), { recursive: true });
  }
  const prisma = "node_modules/prisma/build/index.js";
  run([prisma, "migrate", "deploy", "--config", config]);
  run([prisma, "db", "execute", "--stdin", "--config", config], `
    INSERT INTO users (id, email, role, password_hash, updated_at)
    VALUES ('migration-owner', 'owner-migration@example.test', 'ADMIN', 'unusable-migration-fixture', CURRENT_TIMESTAMP);
    INSERT INTO orders (id, order_number, user_id, customer_email, subtotal_amount, discount_amount,
      shipping_amount, total_amount, payment_intent_id, updated_at)
    VALUES ('migration-order', 'MIGRATION-ORDER', 'migration-owner', 'fixture@example.test', 1300, 200, 100,
      1200, 'pi_migration_fixture', CURRENT_TIMESTAMP);
    INSERT INTO checkout_attempts (id, quote_hash, snapshot, currency, total_amount)
    VALUES ('migration-attempt', 'fixture', '{}', 'usd', 1200);
  `);
  for (const migration of deferred) cpSync(join("prisma/migrations", migration), join(migrationDirectory, migration), { recursive: true });
  run([prisma, "migrate", "deploy", "--config", config]);
  run([prisma, "generate", "--config", config]);
  run(["node_modules/vitest/vitest.mjs", "run", "src/lib/payment-reconciliation.test.ts", "src/lib/customer-identity.integration.test.ts", "src/lib/commerce.integration.test.ts", "src/lib/financial-integrity.integration.test.ts", "src/lib/razorpay.integration.test.ts", "src/lib/storefront.integration.test.ts", ...process.argv.slice(2)]);
} finally {
  rmSync(directory, { recursive: true, force: true });
}
