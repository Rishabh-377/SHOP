const { spawn, spawnSync, execFileSync } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, unlinkSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { basename, dirname, join, resolve } = require("node:path");
const {
  origin, postgresPort, database, role, customerEmail, adminEmail,
  readPrivateFile, validateStripeConfig, validateDatabaseUrl,
} = require("./staging-config.cjs");

const root = resolve(__dirname, "..");
const endpoint = "/api/internal/reservations/cleanup";
const prismaCommand = "node_modules/prisma/build/index.js";
const nextCommand = "node_modules/next/dist/bin/next";
const prismaConfig = "prisma.postgresql.config.ts";
const randomSecret = () => randomBytes(24).toString("hex");
const baseEnv = { HOME: process.env.HOME, PATH: `${dirname(process.execPath)}:${process.env.PATH}`,
  TMPDIR: tmpdir(), NEXT_TELEMETRY_DISABLED: "1" };
// Match initdb's C locale. Homebrew PostgreSQL on macOS needs an explicit
// locale in its process environment before the postmaster forks.
const postgresEnv = { ...baseEnv, LC_ALL: "C", LANG: "C" };

async function run(command, args, options) {
  const child = spawn(command, args, { env: baseEnv, stdio: "inherit", ...options });
  const interrupt = () => child.kill("SIGTERM");
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", interrupt);
  try {
    await new Promise((resolve, reject) => {
      child.on("error", reject);
      child.on("exit", (code, signal) => {
        if (code === 0 || (options?.allowStop && signal === "SIGTERM")) resolve();
        else reject(new Error(`${basename(command)} step failed (${code ?? signal}).`));
      });
    });
  } finally {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
  }
}

function copyCheckout(destination) {
  const paths = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" }).split("\0");
  for (const path of paths) {
    if (!path || path === ".env" || path.split("/").some((part) => part.startsWith(".env."))) continue;
    const to = join(destination, path);
    mkdirSync(dirname(to), { recursive: true });
    cpSync(join(root, path), to);
  }
}

function loadClient(directory, databaseUrl) {
  const { PrismaClient } = require(join(directory, "app/src/generated/prisma/client.ts"));
  const { createDatabaseAdapter } = require(join(directory, "app/scripts/prisma-adapter.cjs"));
  return new PrismaClient({ adapter: createDatabaseAdapter(validateDatabaseUrl(databaseUrl)) });
}

async function seed(directory, settings) {
  const prisma = loadClient(directory, settings.DATABASE_URL);
  const bcrypt = require(join(directory, "app/node_modules/bcryptjs"));
  try {
    const [adminHash, customerHash] = await Promise.all([
      bcrypt.hash(settings.SHOP_STAGE_ADMIN_PASSWORD, 12),
      bcrypt.hash(settings.SHOP_STAGE_CUSTOMER_PASSWORD, 12),
    ]);
    await prisma.$transaction([
      prisma.user.createMany({ data: [
        { email: adminEmail, passwordHash: adminHash, role: "ADMIN", staffRole: "OWNER" },
        { email: customerEmail, passwordHash: customerHash, role: "CUSTOMER" },
      ] }),
      prisma.product.create({ data: { title: "Staging Checkout Item", slug: "staging-checkout-item",
        description: "Synthetic test inventory.", priceInCents: 2400, inventoryCount: 12,
        imageUrl: "/staging-fixture.png", inventoryMovements: { create: { type: "INITIAL", availableDelta: 12,
          reservedDelta: 0, reason: "Synthetic staging fixture" } } } }),
      prisma.coupon.create({ data: { code: "STAGE500", discountType: "FIXED", discountValue: 500, maxUses: 12 } }),
    ]);
    const operator = await prisma.user.findUniqueOrThrow({ where: { email: adminEmail } });
    const { authorizeStaff } = require(join(directory, "app/scripts/staff-activation.cjs"));
    settings.SHOP_STAGE_ADMIN_ACTIVATION = await authorizeStaff(prisma, operator);
  } finally {
    await prisma.$disconnect();
  }
}

async function start(fixture) {
  const config = fixture ? {} : readPrivateFile(join(root, ".env.staging.local"));
  const gateway = fixture ? {
    STRIPE_SECRET_KEY: "sk_test_staging_fixture",
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_test_staging_fixture",
    STRIPE_WEBHOOK_SECRET: `whsec_${randomSecret()}`,
  } : validateStripeConfig(config);
  const bin = process.env.SHOP_POSTGRES_BIN;
  if (!bin) throw new Error("Set SHOP_POSTGRES_BIN to the PostgreSQL 17 executable directory.");
  const directory = mkdtempSync(join(tmpdir(), "shop-staging-"));
  const app = join(directory, "app");
  const data = join(directory, "postgres");
  const postgresLog = join(directory, "postgres.log");
  const pwFile = join(directory, "pg-password");
  const sessionFile = join(directory, "session.env");
  const pgctl = resolve(bin, "pg_ctl");
  const password = randomSecret();
  const settings = {
    ...gateway, NODE_ENV: "production", SHOP_ENV: "local-staging", NEXT_PUBLIC_SHOP_ENV: "local-staging",
    SHOP_STAGING_FIXTURE: fixture ? "1" : "0",
    SHOP_ENABLE_STRIPE_TEST_REFUNDS: !fixture && config.SHOP_ENABLE_STRIPE_TEST_REFUNDS === "1" ? "1" : "0",
    DATABASE_URL: `postgresql://${role}:${password}@127.0.0.1:${postgresPort}/${database}`,
    NEXT_PUBLIC_APP_URL: origin, AUTH_SECRET: randomSecret(), STOCK_CLEANUP_TOKEN: randomSecret(), SHOP_OPERATIONS_TOKEN: randomSecret(),
    STOCK_RESERVATION_MINUTES: "15", LOG_LEVEL: "info",
    SENTRY_DSN: config.SENTRY_DSN || "", NEXT_PUBLIC_SENTRY_DSN: config.NEXT_PUBLIC_SENTRY_DSN || "",
    SENTRY_AUTH_TOKEN: "",
    SHOP_MFA_ACTIVE_KEY: fixture ? "fixture" : config.SHOP_MFA_ACTIVE_KEY || "",
    SHOP_MFA_KEYS: fixture ? JSON.stringify({ fixture: randomBytes(32).toString("base64") }) : config.SHOP_MFA_KEYS || "",
    SHOP_STAGE_ADMIN_PASSWORD: randomSecret(), SHOP_STAGE_CUSTOMER_PASSWORD: randomSecret(),
  };
  if (!settings.SHOP_MFA_ACTIVE_KEY || !settings.SHOP_MFA_KEYS) throw new Error("Configure a staging-specific MFA key ring.");
  let running = false;
  try {
    copyCheckout(app);
    // A local placeholder keeps fixture page and image requests off external hosts.
    mkdirSync(join(app, "public"), { recursive: true });
    writeFileSync(join(app, "public/staging-fixture.png"), Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aWQAAAAASUVORK5CYII=", "base64"));
    writeFileSync(pwFile, `${password}\n`, { mode: 0o600, flag: "wx" });
    try {
      await run(resolve(bin, "initdb"), ["-D", data, "-U", role, "-A", "scram-sha-256",
        "--pwfile", pwFile, "--locale=C", "--encoding=UTF8"], { env: postgresEnv });
    } finally {
      unlinkSync(pwFile);
    }
    // Initialize only this newly created cluster. Single-user mode never connects to an existing listener.
    const created = spawnSync(resolve(bin, "postgres"), ["--single", "-D", data, "postgres"], {
      env: postgresEnv, input: `CREATE DATABASE ${database};\n`, encoding: "utf8", maxBuffer: 65536,
    });
    if (created.status !== 0 || /ERROR|FATAL/.test(created.stderr || "")) {
      throw new Error("Unable to create the disposable staging database.");
    }
    try {
      await run(pgctl, ["-D", data, "-l", postgresLog, "-o",
        `-p ${postgresPort} -h 127.0.0.1 -c unix_socket_directories='' -c timezone=UTC`, "-w", "start"], { env: postgresEnv });
    } catch (error) {
      let tail;
      try {
        tail = readFileSync(postgresLog, "utf8").trimEnd().split("\n").slice(-20).join("\n");
      } catch {
        tail = "PostgreSQL did not produce a readable startup log.";
      }
      throw new Error(`PostgreSQL startup failed (LC_ALL=C). ${error.message}\nLog: ${postgresLog}\n${tail}`);
    }
    running = true;
    const env = { ...baseEnv, ...settings };
    delete env.SHOP_STAGE_ADMIN_PASSWORD;
    delete env.SHOP_STAGE_CUSTOMER_PASSWORD;
    await run(process.execPath, ["scripts/check-lockfile.cjs"], { cwd: app });
    await run("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund", "--include=dev"], { cwd: app });
    await run(process.execPath, [prismaCommand, "generate", "--config", prismaConfig], { env, cwd: app });
    await run(process.execPath, ["scripts/check-prisma-provider.cjs", "postgres"], { env, cwd: app });
    await run(process.execPath, [prismaCommand, "migrate", "deploy", "--config", prismaConfig], { env, cwd: app });
    await seed(directory, settings);
    await run(process.execPath, [nextCommand, "build", "--turbopack"], { env, cwd: app });
    writeFileSync(sessionFile, Object.entries(settings).map(([key, value]) => `${key}=${JSON.stringify(value)}\n`).join(""),
      { mode: 0o600, flag: "wx" });
    console.log(`\nStaging: ${origin} (${fixture ? "local fixture" : "Stripe sandbox"})`);
    console.log(`Operator session file (open locally, contains secrets): ${sessionFile}`);
    console.log(`Customer: ${customerEmail}. Administrator: ${adminEmail}.\n`);
    await run(process.execPath, [nextCommand, "start", "--hostname", "127.0.0.1", "--port", new URL(origin).port],
      { env, cwd: app, allowStop: true });
  } finally {
    if (running) {
      const stopped = spawnSync(pgctl, ["-D", data, "-m", "fast", "-w", "stop"], { env: postgresEnv, stdio: "inherit" });
      if (stopped.status !== 0) {
        console.error(`Staging PostgreSQL did not stop. Inspect the cluster at ${data}.`);
        process.exitCode = 1;
      }
    }
    try { unlinkSync(sessionFile); } catch (error) { if (error.code !== "ENOENT") throw error; }
  }
}

function readSession(file) {
  const path = realpathSync(file);
  const directory = dirname(path);
  if (basename(path) !== "session.env" || !basename(directory).startsWith("shop-staging-") ||
      dirname(directory) !== realpathSync(tmpdir())) {
    throw new Error("Supply the private session file reported by the running staging launcher.");
  }
  const values = readPrivateFile(path);
  validateDatabaseUrl(values.DATABASE_URL);
  if (values.SHOP_ENV !== "local-staging" || values.NEXT_PUBLIC_APP_URL !== origin ||
      !/^[a-f\d]{48}$/.test(values.STOCK_CLEANUP_TOKEN || "")) {
    throw new Error("Invalid staging session.");
  }
  return { directory, values };
}

async function cleanup(values) {
  const response = await fetch(new URL(endpoint, origin), {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(35_000),
    headers: { authorization: `Bearer ${values.STOCK_CLEANUP_TOKEN}` },
  });
  if (!response.ok) throw new Error(`Cleanup returned HTTP ${response.status}.`);
  const { results } = await response.json();
  console.log(JSON.stringify({ event: "staging_cleanup", processed: results.length,
    outcomes: results.map(({ outcome }) => outcome) }));
}

async function status(prisma) {
  const now = new Date();
  const open = { status: "OPEN", reservationExpiresAt: { not: null } };
  const held = { status: { in: ["ACTIVE", "CANCELLATION_PENDING"] } };
  const [openCheckouts, expiredCheckouts, cancellationPending, activeReservations, oldest, reconciliationRecords, cleanupOutcomes] =
    await prisma.$transaction([
      prisma.checkoutAttempt.count({ where: open }),
      prisma.checkoutAttempt.count({ where: { ...open, reservationExpiresAt: { lte: now } } }),
      prisma.checkoutAttempt.count({ where: { ...open, reservations: { some: { status: "CANCELLATION_PENDING" } } } }),
      prisma.stockReservation.count({ where: { status: "ACTIVE" } }),
      prisma.stockReservation.aggregate({ where: held, _min: { createdAt: true } }),
      prisma.paymentReconciliation.count(),
      prisma.checkoutAttempt.groupBy({ by: ["cleanupError"], where: { ...open, cleanupError: { not: null } }, _count: true }),
    ]);
  console.log(JSON.stringify({ event: "staging_status", openCheckouts, expiredCheckouts,
    cancellationPending, activeReservations, oldestHeldReservationAt: oldest._min.createdAt, reconciliationRecords,
    cleanupOutcomes: Object.fromEntries(cleanupOutcomes.map((row) => [row.cleanupError, row._count])) }));
}

async function verifyPayment(directory, prisma, values, paymentId) {
  if (values.SHOP_STAGING_FIXTURE !== "0" || !/^pi_[a-z\d]+$/i.test(paymentId || "")) {
    throw new Error("Use verify-payment with a Stripe sandbox PaymentIntent reference from staging.");
  }
  const attempt = await prisma.checkoutAttempt.findUnique({
    where: { paymentIntentId: paymentId }, include: { reservations: true },
  });
  if (!attempt) throw new Error("The PaymentIntent does not belong to this disposable staging run.");
  const { STRIPE_SECRET_KEY } = validateStripeConfig(values);
  const Stripe = require(join(directory, "app/node_modules/stripe"));
  const stripe = new Stripe(STRIPE_SECRET_KEY, { timeout: 8000, maxNetworkRetries: 0 });
  let intent;
  try { intent = await stripe.paymentIntents.retrieve(paymentId); }
  catch { throw new Error("Stripe sandbox PaymentIntent lookup failed."); }
  const order = await prisma.order.findUnique({ where: { paymentIntentId: paymentId }, include: { items: true, coupon: true } });
  const reconciliation = await prisma.paymentReconciliation.count({ where: { paymentIntentId: paymentId } });
  const snapshot = JSON.parse(attempt.snapshot);
  const product = await prisma.product.findUniqueOrThrow({ where: { slug: "staging-checkout-item" } });
  const stockByState = await prisma.stockReservation.groupBy({
    by: ["status"], where: { productId: product.id }, _sum: { quantity: true },
  });
  const quantities = Object.fromEntries(stockByState.map((row) => [row.status, row._sum.quantity]));
  const couponUses = attempt.couponId ? await prisma.checkoutAttempt.count({
    where: { couponId: attempt.couponId, status: { in: ["OPEN", "PAID"] } },
  }) : 0;
  const checks = {
    sandbox: intent.livemode === false,
    payment: intent.status === "succeeded" && intent.currency === attempt.currency &&
      intent.amount === attempt.totalAmount && intent.amount_received === attempt.totalAmount,
    association: intent.metadata.checkoutAttemptId === attempt.id,
    order: attempt.status === "PAID" && order?.paymentStatus === "PAID" && order.totalAmount === attempt.totalAmount &&
      order.items.length === snapshot.lines.length && snapshot.lines.every((line) => order.items.some((item) =>
        item.productId === line.productId && item.quantity === line.quantity && item.priceAtPurchase === line.priceInCents)),
    ownership: !!order && order.userId === attempt.userId,
    stock: attempt.reservations.length === snapshot.lines.length && attempt.reservations.length > 0 &&
      attempt.reservations.every((reservation) => reservation.status === "CAPTURED") &&
      product.inventoryCount + product.reservedCount + (quantities.CAPTURED || 0) === 12 &&
      product.reservedCount === (quantities.ACTIVE || 0) + (quantities.CANCELLATION_PENDING || 0),
    coupon: !!order && order.couponId === attempt.couponId && (!order.coupon || order.coupon.currentUses === couponUses),
    noException: reconciliation === 0,
  };
  console.log(JSON.stringify({ event: "staging_payment_verification", customer: attempt.userId ? "signed-in" : "guest", checks }));
  if (!Object.values(checks).every(Boolean)) process.exitCode = 1;
}

async function main() {
  const [action, file, paymentId] = process.argv.slice(2);
  if (action === "start" && (!file || file === "--fixture") && !paymentId) return start(file === "--fixture");
  if (!["cleanup", "status", "smoke", "verify-payment"].includes(action) || !file ||
      (action !== "verify-payment" && paymentId)) {
    throw new Error("Usage: npm run staging -- start [--fixture] | cleanup SESSION | status SESSION | smoke SESSION | verify-payment SESSION PAYMENT_INTENT_ID");
  }
  const { directory, values } = readSession(file);
  if (action === "cleanup") return cleanup(values);
  const prisma = loadClient(directory, values.DATABASE_URL);
  try {
    if (action === "smoke") {
      const { smoke } = require("./staging-smoke.cjs");
      return await smoke(prisma, values, require(join(directory, "app/node_modules/stripe")));
    }
    return await (action === "status" ? status(prisma) : verifyPayment(directory, prisma, values, paymentId));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  // Dependency errors may contain connection details. Print only explicitly authored failures.
  console.error(error.constructor === Error ? error.message : "Staging operation failed. Check the setup and local service status.");
  process.exitCode = 1;
});
