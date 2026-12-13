const { randomUUID } = require("node:crypto");
const { existsSync } = require("node:fs");
const { registerHooks } = require("node:module");
const { extname, resolve } = require("node:path");
const { fileURLToPath, pathToFileURL } = require("node:url");

async function seedIndiaOrders() {
  const sourcePath = resolve(__dirname, "../src");
  const sourceUrl = pathToFileURL(sourcePath).href + "/";
  // Resolve application TypeScript only for this disposable fixture process.
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (!context.parentURL?.startsWith(sourceUrl)) return next(specifier, context);
      if (specifier.startsWith("@/")) return next(pathToFileURL(resolve(sourcePath, specifier.slice(2)) + ".ts").href, context);
      if (specifier.startsWith(".") && !extname(specifier)) {
        const target = new URL(specifier + ".ts", context.parentURL);
        if (existsSync(fileURLToPath(target))) return next(target.href, context);
      }
      return next(specifier, context);
    },
  });
  const { localIndiaDemo } = require("../src/lib/local-demo-mode.ts");
  if (!localIndiaDemo()) { hook.deregister(); throw new Error("Indian demo fixtures require the isolated local launcher."); }
  const { prisma } = require("../src/lib/prisma.ts");
  try {
    const { priceCheckout } = require("../src/lib/checkout-pricing.ts");
    const { completeIndiaDemoOrder } = require("../src/lib/india-demo-order.ts");
    const { recordFulfillment } = require("../src/lib/fulfillment.ts");
    const { approveRefund, requestRefund } = require("../src/lib/refunds.ts");
    const { allocateReturnUnits, issueReturnCredit, parseInvoice } = require("../src/lib/indian-documents.ts");
    const product = await prisma.product.findUniqueOrThrow({ where: { sku: "IN-DEMO-1" } });
    const owner = "demo-administrator";
    const finance = "demo-staff-finance";
    // Operator-only fixture authority. Application entry points retain their live staff and MFA checks.
    const fixture = async () => true;
    for (const [userId, state, postalCode, city, locality, quantity] of [
      ["demo-frequent", "27", "400001", "Mumbai", "Fort", 3],
      ["demo-pending", "29", "560001", "Bengaluru", "Central Bengaluru", 1],
    ]) {
      const destination = { country: "IN", state, postalCode };
      const address = await prisma.address.create({ data: { ...destination, userId, city, locality,
        name: "Synthetic demo recipient", street: "42 Demonstration Lane", phone: "+919876543210" } });
      const items = [{ productId: product.id, quantity }];
      const quote = await priceCheckout(prisma, { items, destination });
      const orderId = await completeIndiaDemoOrder({ items, addressId: address.id, quoteHash: quote.quoteHash, requestId: randomUUID() }, userId);
      for (const status of ["PROCESSING", "READY_TO_SHIP", "SHIPPED", "DELIVERED"]) {
        if (!await recordFulfillment({ orderId, actor: owner, status, carrier: "India Post",
          tracking: `SYNTHETIC-${state}` }, fixture)) throw new Error("Could not complete synthetic dispatch.");
      }
      if (state !== "27") continue;
      const invoice = await prisma.financialDocument.findUniqueOrThrow({ where: { key: `INVOICE:${orderId}` } });
      const line = parseInvoice(invoice.snapshot).lines[0];
      const unit = allocateReturnUnits(line.gst, line.quantity, 0, 1);
      const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId } });
      const returned = await prisma.returnRequest.create({ data: { orderId, requestKey: randomUUID(),
        status: "INSPECTED", reason: "WRONG_ITEM", comment: "Synthetic demo return",
        items: { create: { orderItemId: item.id, quantity: 1, received: 1, disposition: "RESELLABLE" } } } });
      const refund = await requestRefund({ orderId, actor: owner, amount: unit.gross, reason: "RETURN", key: randomUUID() }, fixture);
      if (!refund || !await approveRefund(refund.id, finance, fixture) ||
          !await issueReturnCredit({ returnId: returned.id, refundId: refund.id, actorId: finance }, fixture)) {
        throw new Error("Could not complete synthetic return credit.");
      }
    }
  } finally {
    await prisma.$disconnect();
    hook.deregister();
  }
}

module.exports = seedIndiaOrders;
