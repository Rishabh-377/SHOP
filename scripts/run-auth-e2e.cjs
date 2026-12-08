const { spawnSync } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const { mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { PrismaClient } = require("@prisma/client");

const directory = mkdtempSync(join(tmpdir(), "shop-auth-e2e-"));
const databaseFile = join(directory, "auth.db");
const origin = "http://127.0.0.1:38547";
const adminEmail = "shop-admin@example.test";
const adminPassword = randomBytes(24).toString("hex");
const env = {
  ...process.env,
  NODE_ENV: "production",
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
  SHOP_E2E_ADMIN_EMAIL: adminEmail,
  SHOP_E2E_ADMIN_PASSWORD: adminPassword,
};

function run(args, options = {}) {
  const result = spawnSync(process.execPath, args, { env, stdio: "inherit", ...options });
  if (result.status !== 0) throw new Error(`Fixture step failed: ${args[0]}`);
}

async function main() {
  writeFileSync(databaseFile, "", { flag: "wx" });
  run(["node_modules/prisma/build/index.js", "db", "push", "--skip-generate"]);
  run(["scripts/provision-admin.cjs", adminEmail], {
    input: `${adminPassword}\n`,
    stdio: ["pipe", "inherit", "inherit"],
  });

  const prisma = new PrismaClient({ datasourceUrl: env.DATABASE_URL });
  try {
    await prisma.product.createMany({
      data: [
        { title: "Fixture Archive Item", slug: "fixture-archive", description: "A test archive item." },
        { title: "Fixture Cart Item", slug: "fixture-cart", description: "A test cart item." },
      ].map((product) => ({
        ...product, priceInCents: 1200, inventoryCount: 3, imageUrl: "https://example.invalid/item.jpg",
      })),
    });
  } finally {
    await prisma.$disconnect();
  }

  run(["node_modules/next/dist/bin/next", "build"]);
  run(["node_modules/@playwright/test/cli.js", "test", ...process.argv.slice(2)]);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => rmSync(directory, { recursive: true, force: true }));
