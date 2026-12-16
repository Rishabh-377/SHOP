const { execFileSync, spawn } = require("node:child_process");
const { randomBytes, randomUUID } = require("node:crypto");
const { closeSync, constants, cpSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync,
  readFileSync, readdirSync, realpathSync, unlinkSync, writeFileSync } = require("node:fs");
const { createServer } = require("node:net");
const { homedir } = require("node:os");
const { parseEnv } = require("node:util");
const { DatabaseSync } = require("node:sqlite");
const { basename, dirname, isAbsolute, join, resolve } = require("node:path");

function privateDirectory(path) {
  const stat = lstatSync(path);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o777) !== 0o700 || realpathSync(path) !== path) {
    throw new Error("Use a canonical owner-only sandbox directory with mode 0700.");
  }
}

function privateFile(path, read = true) {
  if (realpathSync(path) !== path) throw new Error("Sandbox files require canonical paths without symlinks.");
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.uid !== process.getuid() || stat.nlink !== 1 || (stat.mode & 0o777) !== 0o600) {
      throw new Error("Sandbox files must be owner-only regular files with mode 0600.");
    }
    if (!read) return;
    if (stat.size > 16_384) throw new Error("Invalid sandbox configuration size.");
    return readFileSync(fd, "utf8");
  } finally {
    closeSync(fd);
  }
}

function lockProject(project) {
  const file = join(project, ".sandbox.lock");
  try { writeFileSync(file, String(process.pid) + "\n", { mode: 0o600, flag: "wx" }); }
  catch { throw new Error("Sandbox already locked. Verify that the launcher and storefront are stopped before removing a stale lock."); }
  return () => unlinkSync(file);
}


const port = 38549;
const origin = `http://127.0.0.1:${port}`;
const keys = ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET", "RAZORPAY_ACCOUNT_ID",
  "SHOP_RAZORPAY_AUTO_CAPTURE", "SHOP_ENABLE_RAZORPAY_TEST_REFUNDS"];

function configuration(file) {
  const values = parseEnv(privateFile(file));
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

const usage = "Usage: npm run staging:razorpay -- init /path/to/razorpay-sandbox.env [private-parent] or resume /path/to/project /path/to/razorpay-sandbox.env";

async function launch(args, fixturePreload, fixtureEnvironment = {}) {
  if (args.length === 1 && !["init", "resume"].includes(args[0])) args = ["init", args[0]];
  const [mode, first, second] = args;
  if (!["init", "resume"].includes(mode) || !first || (mode === "resume" && !second) || args.length > 3) throw new Error(usage);
  if (process.versions.node.split(".")[0] !== "24") throw new Error("Use the repository's pinned Node 24 runtime.");
  const initializing = mode === "init";
  const credentials = configuration(resolve(initializing ? first : second));
  const parent = initializing ? resolve(second ?? join(realpathSync(homedir()), ".shop-razorpay")) : null;
  if (parent && !second) {
    try { mkdirSync(parent, { mode: 0o700 }); }
    catch (error) { if (error.code !== "EEXIST") throw error; }
  }
  if (parent) privateDirectory(parent);
  await checkPort();
  const project = parent ? mkdtempSync(join(parent, "shop-razorpay-")) : resolve(first);
  if (!isAbsolute(project) || !/^shop-razorpay-[A-Za-z0-9]+$/.test(basename(project))) throw new Error("Expected a SHOP sandbox project directory.");
  privateDirectory(dirname(project));
  privateDirectory(project);
  const unlock = lockProject(project);
  try {
    return await runProject(project, initializing, credentials, fixturePreload, fixtureEnvironment, unlock);
  } catch (error) {
    unlock();
    throw error;
  }
}

async function runProject(project, initializing, credentials, fixturePreload, fixtureEnvironment, unlock) {
  const fixtureHome = join(project, "synthetic-accounts");
  const mail = join(project, "private-mail");
  const preload = join(project, "fixture-home.cjs");
  const runtimeFile = join(project, "runtime.json");
  const database = join(project, "prisma", "india-demo.db");
  let runtime;
  if (initializing) {
    for (const folder of ["prisma", "synthetic-accounts", "private-mail"]) mkdirSync(join(project, folder), { mode: 0o700 });
    writeFileSync(preload, 'require("node:os").homedir = () => ' + JSON.stringify(fixtureHome) + ';\n', { mode: 0o600 });
    const paths = ["package.json", "package-lock.json", "tsconfig.json", "prisma7.config.ts", "instrumentation.ts",
      "instrumentation-client.ts", "next.config.mjs", "postcss.config.mjs", "tailwind.config.ts", "public", "scripts", "src"];
    for (const path of paths) cpSync(path, join(project, path), { recursive: true });
    for (const file of readdirSync("prisma").filter(entry => /\.(?:sql|prisma|ts)$/.test(entry))) {
      cpSync(join("prisma", file), join(project, "prisma", file));
    }
    execFileSync("cp", [process.platform === "darwin" ? "-cR" : "-a", "node_modules", project]);
    runtime = { version: 1, instanceId: randomUUID(), environment: "TEST", account: credentials.RAZORPAY_ACCOUNT_ID, keyId: credentials.RAZORPAY_KEY_ID,
      authSecret: randomBytes(48).toString("hex"), mfaKey: randomBytes(32).toString("base64"), operations: randomBytes(48).toString("hex") };
  } else {
    for (const directory of [join(project, "prisma"), fixtureHome, mail]) privateDirectory(directory);
    privateFile(database, false);
    for (const suffix of ["-wal", "-shm", "-journal"]) {
      const sidecar = database + suffix;
      let stat;
      try { stat = lstatSync(sidecar); } catch (error) { if (error.code !== "ENOENT") throw error; }
      if (stat) privateFile(sidecar, false);
    }
    runtime = JSON.parse(privateFile(runtimeFile));
    if (runtime.version !== 1 || !/^[a-f0-9-]{36}$/.test(runtime.instanceId ?? "") || runtime.environment !== "TEST" || runtime.account !== credentials.RAZORPAY_ACCOUNT_ID ||
        runtime.keyId !== credentials.RAZORPAY_KEY_ID || !/^[a-f0-9]{96}$/.test(runtime.authSecret ?? "") ||
        !/^[a-f0-9]{96}$/.test(runtime.operations ?? "") || !/^[A-Za-z0-9+/]{43}=$/.test(runtime.mfaKey ?? "")) {
      throw new Error("Resume requires the original sandbox runtime and dedicated Razorpay test account and key ID.");
    }
    const db = new DatabaseSync(database, { readOnly: true });
    try {
      const marker = db.prepare("SELECT 1 FROM audit_logs WHERE id = ? AND action = ? AND target_id = ?")
        .get(runtime.instanceId, "RAZORPAY_TEST_SANDBOX_INITIALIZED", runtime.account);
      if (!marker) throw new Error("The database does not belong to this sandbox runtime.");
      for (const table of ["provider_checkouts", "provider_webhook_events", "provider_payment_issues"]) {
        if (db.prepare("SELECT 1 FROM " + table + " WHERE account <> ? OR environment <> 'TEST' LIMIT 1").get(runtime.account)) {
          throw new Error("The database contains evidence from a different Razorpay account or mode.");
        }
      }
    } finally {
      db.close();
    }
  }
  const env = {
    PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, LC_ALL: "C", NODE_ENV: "development",
    NEXT_TELEMETRY_DISABLED: "1", SHOP_ENV: "india-demo", SHOP_DISABLE_PAYMENTS: "1",
    DATABASE_URL: "file:./india-demo.db", NEXT_PUBLIC_APP_URL: "http://127.0.0.1:3101",
    AUTH_SECRET: runtime.authSecret, SHOP_MFA_ACTIVE_KEY: "sandbox",
    SHOP_MFA_KEYS: JSON.stringify({ sandbox: runtime.mfaKey }),
    SHOP_MAIL_TRANSPORT: "capture", SHOP_MAIL_CAPTURE_DIRECTORY: mail,
    STRIPE_SECRET_KEY: "sk_test_disabled_local", NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_test_disabled_local",
    SHOP_OPERATIONS_TOKEN: runtime.operations,
  };
  const run = (file, ...options) => execFileSync(process.execPath, [file, ...options], { cwd: project, env, stdio: "inherit" });
  if (initializing) {
    run("node_modules/prisma/build/index.js", "generate", "--config", "prisma7.config.ts");
    run("scripts/check-prisma-provider.cjs", "sqlite");
    env.NODE_OPTIONS = "--require=" + JSON.stringify(preload);
    run("scripts/seed-commercial-demo.cjs");
    delete env.NODE_OPTIONS;
  }
  Object.assign(env, credentials, {
    DATABASE_URL: "file:" + database,
    NEXT_PUBLIC_APP_URL: origin, NODE_ENV: "production", SHOP_ENV: "razorpay-sandbox",
    SHOP_DISABLE_PAYMENTS: "0", NEXT_PUBLIC_SHOP_DISABLE_PAYMENTS: "1",
    SHOP_ENABLE_RAZORPAY_TEST_PAYMENTS: "1", NEXT_PUBLIC_SHOP_RAZORPAY_SANDBOX: "1",
  });
  const next = "node_modules/next/dist/bin/next";
  if (initializing) {
    run(next, "build", "--turbopack");
    privateFile(database, false);
    const db = new DatabaseSync(database);
    try {
      db.prepare("INSERT INTO audit_logs (id, action, target_id) VALUES (?, ?, ?)")
        .run(runtime.instanceId, "RAZORPAY_TEST_SANDBOX_INITIALIZED", runtime.account);
    } finally {
      db.close();
    }
    writeFileSync(runtimeFile, JSON.stringify(runtime) + "\n", { mode: 0o600, flag: "wx" });
  }
  // The real launcher does not load arbitrary Node options from its environment.
  if (fixturePreload) Object.assign(env, fixtureEnvironment, { NODE_OPTIONS: "--require=" + JSON.stringify(fixturePreload) });
  const child = spawn(process.execPath, [next, "start", "--hostname", "127.0.0.1", "--port", String(port)],
    { cwd: project, env, stdio: "inherit" });
  console.log("Razorpay test storefront: " + origin);
  console.log("Private sandbox project: " + project);
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    void fetch(origin + "/api/internal/commerce/maintenance", {
      method: "POST", headers: { Authorization: "Bearer " + env.SHOP_OPERATIONS_TOKEN }, signal: AbortSignal.timeout(110_000),
    }).then(response => { if (!response.ok) console.error("Sandbox payment maintenance will retry."); })
      .catch(() => undefined).finally(() => { running = false; });
  }, 15_000);
  let stopping = false;
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => {
    stopping = true;
    clearInterval(timer);
    child.kill(signal);
  });
  child.once("close", code => {
    clearInterval(timer);
    unlock();
    process.exitCode = stopping && [null, 0, 130, 143].includes(code) ? 0 : code ?? 1;
    console.log("Sandbox retained for recovery: " + project);
  });
  child.once("error", () => { console.error("Sandbox storefront could not start."); process.exitCode = 1; });
  return { project, child };
}

if (require.main === module) launch(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
module.exports = { launch };
