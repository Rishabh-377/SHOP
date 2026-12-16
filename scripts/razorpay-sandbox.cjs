const { execFileSync, spawn } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const { cpSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, writeFileSync } = require("node:fs");
const { createServer } = require("node:net");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { readPrivateFile } = require("./staging-config.cjs");

const port = 38549;
const origin = `http://127.0.0.1:${port}`;
const keys = ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET", "RAZORPAY_ACCOUNT_ID",
  "SHOP_RAZORPAY_AUTO_CAPTURE", "SHOP_ENABLE_RAZORPAY_TEST_REFUNDS"];

function configuration(file) {
  if (!file || !lstatSync(file).isFile()) throw new Error("Pass an owner-only sandbox credentials file as the only argument.");
  const values = readPrivateFile(file);
  if (Object.keys(values).some(key => !keys.includes(key)) ||
      !/^rzp_test_[A-Za-z0-9]{6,64}$/.test(values.RAZORPAY_KEY_ID ?? "") ||
      !/^[A-Za-z0-9]{12,128}$/.test(values.RAZORPAY_KEY_SECRET ?? "") ||
      !/^[!-~]{20,128}$/.test(values.RAZORPAY_WEBHOOK_SECRET ?? "") ||
      values.RAZORPAY_WEBHOOK_SECRET === values.RAZORPAY_KEY_SECRET ||
      !/^acc_[A-Za-z0-9]{1,64}$/.test(values.RAZORPAY_ACCOUNT_ID ?? "") ||
      values.SHOP_RAZORPAY_AUTO_CAPTURE !== "1" ||
      !["0", "1"].includes(values.SHOP_ENABLE_RAZORPAY_TEST_REFUNDS ?? "0")) {
    throw new Error("Use keys from a dedicated Razorpay test account, a distinct webhook secret and verified auto-capture settings.");
  }
  return values;
}

function checkPort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", () => reject(new Error("The Razorpay sandbox requires loopback port 38549.")));
    server.listen(port, "127.0.0.1", () => server.close(resolve));
  });
}

async function launch(args, fixturePreload) {
  if (args.length !== 1) throw new Error("Usage: npm run staging:razorpay -- /path/to/razorpay-sandbox.env");
  if (process.versions.node.split(".")[0] !== "24") throw new Error("Use the repository's pinned Node 24 runtime.");
  const credentials = configuration(resolve(args[0]));
  await checkPort();
  const project = mkdtempSync(join(realpathSync(tmpdir()), "shop-razorpay-"));
  const fixtureHome = join(project, "synthetic-accounts");
  const mail = join(project, "private-mail");
  for (const folder of ["prisma", "synthetic-accounts", "private-mail"]) mkdirSync(join(project, folder), { mode: 0o700 });
  const preload = join(project, "fixture-home.cjs");
  writeFileSync(preload, 'require("node:os").homedir = () => ' + JSON.stringify(fixtureHome) + ';\n', { mode: 0o600 });
  const paths = ["package.json", "package-lock.json", "tsconfig.json", "prisma7.config.ts", "instrumentation.ts",
    "instrumentation-client.ts", "next.config.mjs", "postcss.config.mjs", "tailwind.config.ts", "public", "scripts", "src"];
  for (const path of paths) cpSync(path, join(project, path), { recursive: true });
  for (const file of readdirSync("prisma").filter(entry => /\.(?:sql|prisma|ts)$/.test(entry))) {
    cpSync(join("prisma", file), join(project, "prisma", file));
  }
  execFileSync("cp", [process.platform === "darwin" ? "-cR" : "-a", "node_modules", project]);
  const env = {
    PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, LC_ALL: "C", NODE_ENV: "development",
    NEXT_TELEMETRY_DISABLED: "1", SHOP_ENV: "india-demo", SHOP_DISABLE_PAYMENTS: "1",
    DATABASE_URL: "file:./india-demo.db", NEXT_PUBLIC_APP_URL: "http://127.0.0.1:3101",
    AUTH_SECRET: randomBytes(48).toString("hex"), SHOP_MFA_ACTIVE_KEY: "sandbox",
    SHOP_MFA_KEYS: JSON.stringify({ sandbox: randomBytes(32).toString("base64") }),
    SHOP_MAIL_TRANSPORT: "capture", SHOP_MAIL_CAPTURE_DIRECTORY: mail,
    STRIPE_SECRET_KEY: "sk_test_disabled_local", NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_test_disabled_local",
    SHOP_OPERATIONS_TOKEN: randomBytes(48).toString("hex"),
  };
  const run = (file, ...options) => execFileSync(process.execPath, [file, ...options], { cwd: project, env, stdio: "inherit" });
  run("node_modules/prisma/build/index.js", "generate", "--config", "prisma7.config.ts");
  run("scripts/check-prisma-provider.cjs", "sqlite");
  env.NODE_OPTIONS = "--require=" + JSON.stringify(preload);
  run("scripts/seed-commercial-demo.cjs");
  delete env.NODE_OPTIONS;
  Object.assign(env, credentials, {
    DATABASE_URL: "file:" + join(project, "prisma", "india-demo.db"),
    NEXT_PUBLIC_APP_URL: origin, NODE_ENV: "production", SHOP_ENV: "razorpay-sandbox",
    SHOP_DISABLE_PAYMENTS: "0", NEXT_PUBLIC_SHOP_DISABLE_PAYMENTS: "1",
    SHOP_ENABLE_RAZORPAY_TEST_PAYMENTS: "1", NEXT_PUBLIC_SHOP_RAZORPAY_SANDBOX: "1",
  });
  const next = "node_modules/next/dist/bin/next";
  run(next, "build", "--turbopack");
  // The real launcher does not load arbitrary Node options from its environment.
  if (fixturePreload) env.NODE_OPTIONS = "--require=" + JSON.stringify(fixturePreload);
  const child = spawn(process.execPath, [next, "start", "--hostname", "127.0.0.1", "--port", String(port)],
    { cwd: project, env, stdio: "inherit" });
  console.log("Razorpay test storefront: " + origin);
  console.log("Private disposable project: " + project);
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    void fetch(origin + "/api/internal/commerce/maintenance", {
      method: "POST", headers: { Authorization: "Bearer " + env.SHOP_OPERATIONS_TOKEN }, signal: AbortSignal.timeout(110_000),
    }).then(response => { if (!response.ok) console.error("Sandbox payment maintenance will retry."); })
      .catch(() => undefined).finally(() => { running = false; });
  }, 15_000);
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => child.kill(signal));
  child.on("exit", code => {
    clearInterval(timer);
    process.exitCode = code ?? 0;
    console.log("Disposable sandbox retained for reconciliation: " + project);
  });
}

if (require.main === module) launch(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
module.exports = { launch };
