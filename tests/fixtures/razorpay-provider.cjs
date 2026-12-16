const { readFileSync, renameSync, writeFileSync } = require("node:fs");
const ledger = process.env.SHOP_RAZORPAY_E2E_LEDGER;
const original = globalThis.fetch;

function state() {
  try { return JSON.parse(readFileSync(ledger, "utf8")); }
  catch (error) {
    if (error.code === "ENOENT") return { orders: {}, captured: {}, refunds: {}, orderPosts: 0, refundPosts: 0 };
    throw error;
  }
}

function save(value) {
  const tmp = ledger + ".writing";
  writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 });
  renameSync(tmp, ledger);
}

globalThis.fetch = async (input, options) => {
  const url = new URL(typeof input === "string" ? input : input.url ?? input);
  if (url.hostname !== "api.razorpay.com") {
    if (url.hostname === "127.0.0.1") return original(input, options);
    throw new Error("Browser payment fixture blocks network access.");
  }
  const data = state();
  if (url.pathname === "/v1/orders" && options?.method === "POST") {
    const body = JSON.parse(options.body);
    const id = "order_" + body.notes.shop_checkout.slice(0, 20);
    if (data.orders[id]) throw new Error("Duplicate provider order call.");
    const order = { ...body, id, status: "created", amount_paid: 0, amount_due: body.amount };
    data.orders[id] = order;
    data.orderPosts++;
    save(data);
    return Response.json(order);
  }
  if (/^\/v1\/refunds\/rfnd_[A-Za-z0-9]+$/.test(url.pathname)) {
    const record = data.refunds[url.pathname.split("/").at(-1)];
    return Response.json(record?.item ?? {}, { status: record ? 200 : 404 });
  }
  const match = /^\/v1\/(orders|payments)\/(order_|pay_)([A-Za-z0-9]+)(\/(?:payments|refunds?))?$/.exec(url.pathname);
  const order = match && data.orders["order_" + match[3]];
  if (!order) return Response.json({}, { status: 404 });
  const paymentId = "pay_" + match[3];
  if (match[1] === "payments" && !match[4] && !data.captured[order.id]) {
    // The existing simulated callback acts as the provider capture signal.
    data.captured[order.id] = true;
    save(data);
  }
  const captured = Boolean(data.captured[order.id]);
  const refunds = Object.values(data.refunds).map(record => record.item).filter(item => item.payment_id === paymentId);
  const refunded = refunds.reduce((sum, item) => sum + item.amount, 0);
  const payment = { id: paymentId, order_id: order.id, currency: "INR", amount: order.amount, captured, amount_refunded: refunded,
    status: captured ? (refunded === order.amount ? "refunded" : "captured") : "authorized" };
  if (match[4] === "/refunds") return Response.json({ items: refunds });
  if (match[4] === "/refund" && options?.method === "POST" && captured) {
    const key = new Headers(options.headers).get("X-Refund-Idempotency");
    const body = JSON.parse(options.body);
    if (!key || body.amount + refunded > order.amount) return Response.json({}, { status: 400 });
    const id = "rfnd_" + (data.refundPosts + 1);
    if (Object.values(data.refunds).some(refund => refund.key === key)) throw new Error("Duplicate fixture refund POST.");
    const item = { id, payment_id: paymentId, currency: "INR", amount: body.amount, receipt: body.receipt, notes: body.notes, status: "processed" };
    data.refunds[id] = { key, item };
    data.refundPosts++;
    save(data);
    return Response.json(item);
  }
  if (match[1] === "payments") return Response.json(payment);
  if (match[4]) return Response.json({ items: captured ? [payment] : [] });
  return Response.json({ ...order, status: "paid", amount_paid: order.amount, amount_due: 0 });
};
