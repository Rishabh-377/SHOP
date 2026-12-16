const { mkdtempSync, writeFileSync, rmSync, realpathSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const { join, resolve } = require("node:path");
const { tmpdir } = require("node:os");

const directory = mkdtempSync(join(realpathSync(tmpdir()), "shop-razorpay-browser-"));
try {
  const key = "SyntheticBrowserCheckoutKey";
  const config = join(directory, "sandbox.env");
  writeFileSync(config, [
    "RAZORPAY_KEY_ID=rzp_" + "test_SyntheticBrowserFixture",
    "RAZORPAY_KEY_SECRET=" + key,
    "RAZORPAY_WEBHOOK_SECRET=SyntheticBrowserWebhookKey",
    "RAZORPAY_ACCOUNT_ID=acc_SyntheticBrowserFixture",
    "SHOP_RAZORPAY_AUTO_CAPTURE=1",
    "SHOP_ENABLE_RAZORPAY_TEST_REFUNDS=1",
  ].join("\n"), { mode: 0o600 });
  const result = spawnSync(process.execPath, ["node_modules/@playwright/test/cli.js", "test", ...process.argv.slice(2)], {
    stdio: "inherit", env: { ...process.env, SHOP_RAZORPAY_E2E: "1", SHOP_E2E_ORIGIN: "http://127.0.0.1:38549",
      SHOP_RAZORPAY_E2E_HOME: directory, SHOP_RAZORPAY_E2E_CREDENTIALS: config, SHOP_RAZORPAY_E2E_KEY: key, SHOP_RAZORPAY_E2E_PROVIDER: resolve("tests/fixtures/razorpay-provider.cjs") },
  });
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(directory, { recursive: true, force: true });
}
