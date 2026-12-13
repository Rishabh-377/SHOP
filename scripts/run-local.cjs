const { spawn, execFileSync } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const { mkdtempSync, chmodSync, existsSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { createServer } = require("node:net");

const india = process.argv[2] === "--india-demo";
const demo = india || process.argv[2] === "--demo";
const port = india ? 3101 : demo ? 3100 : 3000;
const env = {
  ...process.env,
  NODE_ENV: "development",
  SHOP_ENV: india ? "india-demo" : demo ? "commercial-demo" : "local-development",
  SHOP_PRIVATE_DEMO_MAIL: demo ? "1" : "0",
  NEXT_TELEMETRY_DISABLED: "1",
  NEXT_PUBLIC_SHOP_DEMO: demo ? "1" : "0",
  SHOP_DISABLE_PAYMENTS: "1",
  NEXT_PUBLIC_SHOP_DISABLE_PAYMENTS: "1",
  NEXT_PUBLIC_SHOP_INDIA_DEMO: india ? "1" : "0",
  DATABASE_URL: india ? "file:./india-demo.db" : demo ? "file:./commercial-demo.db" : "file:./dev.db",
  NEXT_PUBLIC_APP_URL: `http://127.0.0.1:${port}`,
  STRIPE_SECRET_KEY: "sk_test_disabled_local",
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_test_disabled_local",
  STRIPE_WEBHOOK_SECRET: "whsec_disabled_local",
  STOCK_CLEANUP_TOKEN: "",
  SHOP_OPERATIONS_TOKEN: "",
  SENTRY_DSN: "",
  NEXT_PUBLIC_SENTRY_DSN: "",
  SENTRY_AUTH_TOKEN: "",
};

function run(args) {
  execFileSync(process.execPath, args, { env, stdio: "inherit" });
}

function availablePort() {
  return new Promise((resolve, reject) => {
    const listener = createServer();
    listener.once("error", (error) => reject(new Error(error.code === "EADDRINUSE" ?
      `Port ${port} is already in use. Refresh the existing site or stop its SHOP launcher first.` : "Unable to check the localhost port.")));
    listener.listen(port, "127.0.0.1", () => listener.close(resolve));
  });
}

async function main() {
  if (Number(process.versions.node.split(".")[0]) !== 24) throw new Error("Use Node 24 LTS for the local website.");
  await availablePort();
  run([join("node_modules", "prisma", "build", "index.js"), "generate", "--config", "prisma7.config.ts"]);
  run(["scripts/check-prisma-provider.cjs", "sqlite"]);
  const mailDirectory = mkdtempSync(join(tmpdir(), "shop-private-mail-"));
  chmodSync(mailDirectory, 0o700);
  env.SHOP_MAIL_TRANSPORT = "capture";
  env.SHOP_MAIL_CAPTURE_DIRECTORY = mailDirectory;
  console.log(`Private synthetic mail: ${mailDirectory}`);
  if (demo) {
    const { credentialsPath, readCredentials, writeCredentials } = require("./local-demo-secrets.cjs");
    const path = credentialsPath(india ? "india-demo-mfa.json" : "commercial-demo-mfa.json");
    if (!existsSync(path)) writeCredentials(path, { fixture: randomBytes(32).toString("base64") });
    env.SHOP_MFA_ACTIVE_KEY = "fixture";
    env.SHOP_MFA_KEYS = JSON.stringify(readCredentials(path));
    env.AUTH_SECRET = randomBytes(32).toString("hex");
    run(["scripts/seed-commercial-demo.cjs"]);
    env.NODE_ENV = "production";
    run([join("node_modules", "next", "dist", "bin", "next"), "build", "--turbopack"]);
  } else {
    run(["scripts/dev-database.cjs", "check"]);
  }
  console.log(`Storefront: http://127.0.0.1:${port}/`);
  console.log(`Administrator: http://127.0.0.1:${port}/admin`);
  const child = spawn(process.execPath,
    [join("node_modules", "next", "dist", "bin", "next"), ...(demo ? ["start"] : ["dev", "--turbopack"]), "--hostname", "127.0.0.1", "--port", String(port)],
    { env, stdio: "inherit" });
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
  child.on("exit", (code) => { process.exitCode = code ?? 0; });
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
