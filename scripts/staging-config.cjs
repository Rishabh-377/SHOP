const { parseEnv } = require("node:util");
const { readFileSync, statSync } = require("node:fs");

const origin = "http://127.0.0.1:38548";
const postgresPort = 55438;
const database = "shop_staging";
const role = "shop_stage";
const customerEmail = "shop-staging-customer@example.test";
const adminEmail = "shop-staging-admin@example.test";

function validateStripeConfig(values) {
  const formats = {
    STRIPE_SECRET_KEY: /^(?:sk|rk)_test_[a-z\d]{16,}$/i,
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: /^pk_test_[a-z\d]{16,}$/i,
    STRIPE_WEBHOOK_SECRET: /^whsec_[a-z\d]{16,}$/i,
  };
  for (const [name, format] of Object.entries(formats)) {
    const value = values[name] || "";
    if (!format.test(value) || /placeholder|replace|fixture|example/i.test(value)) {
      throw new Error(`Set ${name} to a credential from the dedicated Stripe sandbox.`);
    }
  }
  return Object.fromEntries(Object.keys(formats).map((name) => [name, values[name]]));
}

function readPrivateFile(file) {
  const stats = statSync(file);
  if (!stats.isFile() || stats.uid !== process.getuid() || (stats.mode & 0o077) !== 0) {
    throw new Error("Use a credential file owned by the current user and run chmod 600 on it.");
  }
  return parseEnv(readFileSync(file, "utf8"));
}

function validateDatabaseUrl(value) {
  const url = new URL(value);
  if (url.protocol !== "postgresql:" || url.host !== `127.0.0.1:${postgresPort}` ||
      url.username !== role || !/^[a-f\d]{48}$/.test(url.password) ||
      url.pathname !== `/${database}` || url.search || url.hash) {
    throw new Error("Expected the staging runner's private loopback database.");
  }
  return url.href;
}

module.exports = { origin, postgresPort, database, role, customerEmail, adminEmail,
  readPrivateFile, validateStripeConfig, validateDatabaseUrl };
