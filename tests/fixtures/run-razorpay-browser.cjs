const { writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { launch } = require("../../scripts/razorpay-sandbox.cjs");

const { SHOP_RAZORPAY_E2E, SHOP_RAZORPAY_E2E_HOME, SHOP_RAZORPAY_E2E_PROVIDER, SHOP_RAZORPAY_E2E_CREDENTIALS } = process.env;
if (SHOP_RAZORPAY_E2E !== "1" || !SHOP_RAZORPAY_E2E_PROVIDER || !SHOP_RAZORPAY_E2E_HOME) {
  throw new Error("Use the isolated browser runner.");
}
const project = process.argv[2];
const args = project ? ["resume", project, SHOP_RAZORPAY_E2E_CREDENTIALS] :
  ["init", SHOP_RAZORPAY_E2E_CREDENTIALS, SHOP_RAZORPAY_E2E_HOME];
launch(args, SHOP_RAZORPAY_E2E_PROVIDER, {
  SHOP_RAZORPAY_E2E_LEDGER: join(SHOP_RAZORPAY_E2E_HOME, "provider-ledger.json"),
}).then(({ project }) => {
  writeFileSync(join(SHOP_RAZORPAY_E2E_HOME, "project"), project, { mode: 0o600 });
}).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
