const { launch } = require("../../scripts/razorpay-sandbox.cjs");

if (process.env.SHOP_RAZORPAY_E2E !== "1" || !process.env.SHOP_RAZORPAY_E2E_PROVIDER) throw new Error("Use the isolated browser runner.");
launch([process.env.SHOP_RAZORPAY_E2E_CREDENTIALS], process.env.SHOP_RAZORPAY_E2E_PROVIDER).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
