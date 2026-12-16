const original = globalThis.fetch;
const orders = new Map();
const captured = new Set();

globalThis.fetch = async (input, options) => {
  const url = new URL(typeof input === "string" ? input : input.url ?? input);
  if (url.hostname !== "api.razorpay.com") {
    if (url.hostname === "127.0.0.1") return original(input, options);
    throw new Error("Browser payment fixture blocks network access.");
  }
  if (url.pathname === "/v1/orders" && options?.method === "POST") {
    const body = JSON.parse(options.body);
    const id = "order_" + body.notes.shop_checkout.slice(0, 20);
    if (orders.has(id)) throw new Error("Duplicate provider order call.");
    const order = { ...body, id, status: "created", amount_paid: 0, amount_due: body.amount };
    orders.set(id, order);
    return Response.json(order);
  }
  const match = /^\/v1\/(orders|payments)\/(order_|pay_)([A-Za-z0-9]+)(\/payments)?$/.exec(url.pathname);
  const order = match && orders.get("order_" + match[3]);
  if (!order) return Response.json({}, { status: 404 });
  const payment = { id: "pay_" + match[3], order_id: order.id, currency: "INR", amount: order.amount,
    captured: true, amount_refunded: 0, status: "captured" };
  if (match[1] === "payments") {
    captured.add(order.id);
    return Response.json(payment);
  }
  if (match[4]) return Response.json({ items: captured.has(order.id) ? [payment] : [] });
  return Response.json({ ...order, status: "paid", amount_paid: order.amount, amount_due: 0 });
};
