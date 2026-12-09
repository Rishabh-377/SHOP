const { spawn, execFileSync } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const { mkdtempSync, chmodSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");

const demo = process.argv[2] === "--demo";
const port = demo ? 3100 : 3000;
const env = {
  ...process.env,
  NODE_ENV: "development",
  SHOP_ENV: demo ? "commercial-demo" : "local-development",
  NEXT_PUBLIC_SHOP_DEMO: demo ? "1" : "0",
  SHOP_DISABLE_PAYMENTS: "1",
  NEXT_PUBLIC_SHOP_DISABLE_PAYMENTS: "1",
  DATABASE_URL: demo ? "file:./commercial-demo.db" : "file:./dev.db",
  NEXT_PUBLIC_APP_URL: `http://127.0.0.1:${port}`,
  STRIPE_SECRET_KEY: "sk_test_disabled_local",
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_test_disabled_local",
  STRIPE_WEBHOOK_SECRET: "whsec_disabled_local",
  STOCK_CLEANUP_TOKEN: "",
  SENTRY_DSN: "",
  NEXT_PUBLIC_SENTRY_DSN: "",
  SENTRY_AUTH_TOKEN: "",
};

function run(args) {
  execFileSync(process.execPath, args, { env, stdio: "inherit" });
}

try {
  if (Number(process.versions.node.split(".")[0]) !== 24) throw new Error("Use Node 24 LTS for the local website.");
  const mailDirectory = mkdtempSync(join(tmpdir(), "shop-private-mail-"));
  chmodSync(mailDirectory, 0o700);
  env.SHOP_MAIL_TRANSPORT = "capture";
  env.SHOP_MAIL_CAPTURE_DIRECTORY = mailDirectory;
  console.log(`Private synthetic mail: ${mailDirectory}`);
  if (demo) {
    env.AUTH_SECRET = randomBytes(32).toString("hex");
    run(["scripts/seed-commercial-demo.cjs"]);
  } else {
    run(["scripts/dev-database.cjs", "check"]);
  }
  console.log(`Storefront: http://127.0.0.1:${port}/`);
  console.log(`Administrator: http://127.0.0.1:${port}/admin`);
  const child = spawn(process.execPath,
    [join("node_modules", "next", "dist", "bin", "next"), "dev", "--hostname", "127.0.0.1", "--port", String(port)],
    { env, stdio: "inherit" });
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
  child.on("exit", (code) => { process.exitCode = code ?? 0; });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
