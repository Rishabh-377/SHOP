const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { origin } = require("./staging-config.cjs");

async function smoke(prisma, values, Stripe) {
  assert.equal(values.SHOP_STAGING_FIXTURE, "1", "The smoke test requires the offline fixture launcher.");
  const suffix = randomUUID().replaceAll("-", "");
  const attemptId = `smoke-${suffix}`;
  const intentId = `pi_smoke${suffix}`;
  const expiresAt = new Date(Date.now() - 60_000);
  const stock = () => prisma.product.findUniqueOrThrow({ where: { id: attemptId } });
  const coupon = () => prisma.coupon.findUniqueOrThrow({ where: { id: attemptId } });
  const reservation = () => prisma.stockReservation.findFirstOrThrow({ where: { attemptId } });
  const request = (path, options) => fetch(new URL(path, origin), {
    ...options, redirect: "error", signal: AbortSignal.timeout(25_000),
  });
  const cleanupPath = "/api/internal/reservations/cleanup";
  assert.equal((await request("/", { method: "GET" })).status, 200);
  assert.equal((await request(cleanupPath, { method: "POST" })).status, 404);
  await prisma.$transaction([
    prisma.product.create({ data: { id: attemptId, slug: attemptId, title: "Stage smoke test",
      description: "Synthetic smoke fixture", imageUrl: "/staging-fixture.png", priceInCents: 2400,
      inventoryCount: 0, reservedCount: 1, isActive: false } }),
    prisma.coupon.create({ data: { id: attemptId, code: `SMOKE${suffix}`, currentUses: 1,
      discountType: "FIXED", discountValue: 500, isActive: false } }),
    prisma.checkoutAttempt.create({ data: {
      id: attemptId, quoteHash: "fixture", paymentIntentId: intentId, totalAmount: 1900,
      currency: "usd", snapshot: "{}", couponId: attemptId, reservationExpiresAt: expiresAt,
    } }),
    prisma.stockReservation.create({ data: { attemptId, productId: attemptId, quantity: 1, expiresAt } }),
  ]);
  const headers = { authorization: `Bearer ${values.STOCK_CLEANUP_TOKEN}` };
  const [first, second] = await Promise.all([1, 2].map(() => request(cleanupPath, { method: "POST", headers })));
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  const results = [...(await first.json()).results, ...(await second.json()).results];
  assert.deepEqual(results.filter(({ id }) => id === attemptId), [{ id: attemptId, outcome: "RETRY_STRIPE" }]);
  assert.equal((await reservation()).status, "CANCELLATION_PENDING");
  assert.equal((await stock()).reservedCount, 1);
  assert.equal((await coupon()).currentUses, 1);

  // Local-only event. It stands in for Stripe confirming cancellation after the failed lookup.
  const stripe = new Stripe("sk_test_staging_fixture");
  const payload = JSON.stringify({ id: `evt_smoke${suffix}`, type: "payment_intent.canceled",
    livemode: false, created: Math.floor(Date.now() / 1000), data: { object: {
      id: intentId, status: "canceled", amount_received: 0,
      metadata: { checkoutAttemptId: attemptId },
    } } });
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: values.STRIPE_WEBHOOK_SECRET });
  const deliver = () => request("/api/webhooks/stripe", {
    method: "POST", body: payload, headers: { "stripe-signature": signature },
  });
  assert.equal((await deliver()).status, 200);
  assert.equal((await deliver()).status, 200);
  assert.equal((await reservation()).status, "RELEASED");
  assert.equal((await stock()).inventoryCount, 1);
  assert.equal((await stock()).reservedCount, 0);
  assert.equal((await coupon()).currentUses, 0);
  assert.equal(await prisma.order.count({ where: { paymentIntentId: intentId } }), 0);
  console.log("Fixture smoke passed: storefront, cleanup authentication and single lease, retained hold, signed synthetic cancellation, and exactly-once release.");
}

module.exports = { smoke };
