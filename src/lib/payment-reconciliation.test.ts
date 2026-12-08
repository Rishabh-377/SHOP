import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";
import Stripe from "stripe";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { POST } from "@/app/api/webhooks/stripe/route";
import { processPaymentEvent } from "./payment-reconciliation";

const fixture = vi.hoisted(() => ({ db: null as unknown as PrismaClient }));
vi.mock("./prisma", () => ({ get prisma() { return fixture.db; } }));
vi.mock("./auth", () => ({ getCurrentCustomer: async () => null }));
vi.mock("./order-access", () => ({ grantGuestOrderAccess: async () => {} }));
const directory = mkdtempSync(join(tmpdir(), "shop-reconcile-"));
const file = join(directory, "test.db");
const stripe = new Stripe("sk_test_reconciliation_fixture");

beforeAll(async () => {
  writeFileSync(file, "", { flag: "wx" });
  execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "db", "push", "--skip-generate"], {
    env: { ...process.env, DATABASE_URL: `file:${file}` }, stdio: "ignore",
  });
  fixture.db = new PrismaClient({ datasourceUrl: `file:${file}` });
});

afterAll(async () => {
  await fixture.db?.$disconnect();
  rmSync(directory, { recursive: true, force: true });
});

async function seed(name: string, stock = 3) {
  await fixture.db.product.create({ data: {
    id: name, title: name, slug: name, description: "Fixture",
    imageUrl: "https://example.test/product", priceInCents: 1600, inventoryCount: stock,
  } });
  await fixture.db.checkoutAttempt.create({ data: {
    id: name, quoteHash: "fixture", currency: "usd", totalAmount: 1200, paymentIntentId: `pi_${name}`,
    snapshot: JSON.stringify({
      lines: [{ productId: name, quantity: 1, priceInCents: 1400 }],
      subtotal: 1400, discount: 200, shipping: 0, tax: 0,
    }),
  } });
}

function event(name: string, override = {}, type = "payment_intent.succeeded", suffix = "1") {
  return {
    id: `evt_${name}_${suffix}`, type, created: 100, livemode: false,
    data: { object: {
      id: `pi_${name}`, status: "succeeded", amount: 1200, amount_received: 1200, currency: "usd",
      receipt_email: "receipt@example.test",
      shipping: { name: "Fixture", address: { line1: "Fixture Address", country: "US" } },
      metadata: { checkoutAttemptId: name }, ...override,
    } },
  } as unknown as Stripe.Event;
}

it("rejects invalid webhook signatures", async () => {
  const request = new Request("https://shop.example.test/api/webhooks/stripe", {
    method: "POST", headers: { "stripe-signature": "invalid" }, body: "fixture",
  });
  expect((await POST(request)).status).toBe(400);
});

it("uses immutable prices, confirms a signed event, and ignores replays and late failures", async () => {
  await seed("duplicate");
  const body = JSON.stringify(event("duplicate"));
  const { env } = await import("./env");
  const signature = stripe.webhooks.generateTestHeaderString({ payload: body, secret: env.STRIPE_WEBHOOK_SECRET });
  expect((await POST(new Request("https://shop.example.test/webhook", {
    method: "POST", headers: { "stripe-signature": signature }, body,
  }))).status).toBe(200);
  await processPaymentEvent(event("duplicate", {}, "payment_intent.succeeded", "2"));
  await processPaymentEvent(event("duplicate", { status: "requires_payment_method" }, "payment_intent.payment_failed"));
  const order = await fixture.db.order.findUnique({ where: { paymentIntentId: "pi_duplicate" }, include: { items: true } });
  expect(order).toMatchObject({ subtotalAmount: 1400, discountAmount: 200, totalAmount: 1200,
    items: [{ priceAtPurchase: 1400, quantity: 1 }] });
  expect(await fixture.db.product.findUnique({ where: { id: "duplicate" } })).toMatchObject({ inventoryCount: 2 });
  expect(await fixture.db.checkoutAttempt.findUnique({ where: { id: "duplicate" } })).toMatchObject({ status: "PAID", failedAt: null });
});

it.each([
  ["amount", { amount_received: 1 }, "AMOUNT_MISMATCH"],
  ["currency", { currency: "eur" }, "CURRENCY_MISMATCH"],
  ["association", { metadata: { checkoutAttemptId: "elsewhere" } }, "ASSOCIATION_MISMATCH"],
])("stores a durable %s exception and withholds fulfillment", async (name, override, reason) => {
  await seed(name);
  await processPaymentEvent(event(name, override));
  expect(await fixture.db.paymentReconciliation.findUnique({ where: { paymentIntentId: `pi_${name}` } }))
    .toMatchObject({ reason, expectedAmount: 1200 });
  expect(await fixture.db.order.findUnique({ where: { paymentIntentId: `pi_${name}` } })).toBeNull();
  expect(await fixture.db.product.findUnique({ where: { id: name } })).toMatchObject({ inventoryCount: 3 });
});

it("keeps delayed payments open and records paid stock failures", async () => {
  await seed("stock", 0);
  await processPaymentEvent(event("stock", { status: "processing" }, "payment_intent.processing"));
  expect(await fixture.db.checkoutAttempt.findUnique({ where: { id: "stock" } })).toMatchObject({ status: "OPEN" });
  await processPaymentEvent(event("stock"));
  expect(await fixture.db.paymentReconciliation.findUnique({ where: { paymentIntentId: "pi_stock" } }))
    .toMatchObject({ reason: "INSUFFICIENT_STOCK" });
  expect(await fixture.db.order.findUnique({ where: { paymentIntentId: "pi_stock" } })).toBeNull();
});

it("allows one order and one stock decrement across concurrent success deliveries", async () => {
  await seed("concurrent");
  const results = await Promise.allSettled([
    processPaymentEvent(event("concurrent")),
    processPaymentEvent(event("concurrent", {}, "payment_intent.succeeded", "2")),
  ]);
  for (const result of results) {
    if (result.status === "rejected") await processPaymentEvent(event("concurrent"));
  }
  expect(await fixture.db.order.count({ where: { paymentIntentId: "pi_concurrent" } })).toBe(1);
  expect(await fixture.db.product.findUnique({ where: { id: "concurrent" } })).toMatchObject({ inventoryCount: 2 });
}, 20_000);

it("reserves the last coupon slot once, keeps it through failed payment, and releases it on cancellation", async () => {
  await seed("coupon-product");
  await fixture.db.coupon.create({
    data: { code: "LAST-SLOT", discountType: "FIXED", discountValue: 200, maxUses: 1 },
  });
  const { priceCheckout } = await import("./checkout-pricing");
  const { POST: beginCheckout } = await import("@/app/api/checkout/route");
  const liveStripe = (await import("./stripe")).stripe;
  const create = vi.spyOn(liveStripe.paymentIntents, "create").mockImplementation(async (input) => ({
    id: "pi_coupon_reserved", client_secret: "fixture-client",
    amount: input.amount, currency: input.currency, metadata: input.metadata,
  } as never));
  try {
    const cart = { items: [{ productId: "coupon-product", quantity: 1 }], couponCode: "last-slot" };
    const quote = await priceCheckout(fixture.db, cart);
    const payload = (attemptId: string) => new Request("https://shop.example.test/api/checkout", {
      method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": "fixture-coupon" },
      body: JSON.stringify({ ...cart, attemptId, quoteHash: quote.quoteHash }),
    });
    const [a, b] = await Promise.all([
      beginCheckout(payload("ba302068-4713-4708-a954-4c7600472347")),
      beginCheckout(payload("d529c6ad-040f-4c90-8f9b-9d099759a91c")),
    ]);
    expect([a.status, b.status].filter((status) => status === 200)).toHaveLength(1);
    expect(create).toHaveBeenCalledTimes(1);
    const attempt = await fixture.db.checkoutAttempt.findUniqueOrThrow({ where: { paymentIntentId: "pi_coupon_reserved" } });
    const found = () => fixture.db.coupon.findUnique({ where: { code: "LAST-SLOT" } });
    expect(await found()).toMatchObject({ currentUses: 1 });

    const status = { id: "pi_coupon_reserved", metadata: { checkoutAttemptId: attempt.id } };
    await processPaymentEvent(event("coupon_reserved", { ...status, status: "requires_payment_method" }, "payment_intent.payment_failed"));
    expect(await found()).toMatchObject({ currentUses: 1 });
    await processPaymentEvent(event("coupon_reserved", { ...status, status: "canceled" }, "payment_intent.canceled"));
    await processPaymentEvent(event("coupon_reserved", { ...status, status: "canceled" }, "payment_intent.canceled", "repeat"));
    expect(await found()).toMatchObject({ currentUses: 0 });
  } finally {
    create.mockRestore();
  }
}, 20_000);

it("rejects expired coupons, coupon minimum failures, and a fully discounted subtotal", async () => {
  await seed("coupon-denial");
  await fixture.db.coupon.createMany({ data: [
    { code: "EXPIRED", discountType: "FIXED", discountValue: 100, expiresAt: new Date(0) },
    { code: "MINIMUM", discountType: "FIXED", discountValue: 100, minOrderInCents: 2000 },
    { code: "ZERO", discountType: "FIXED", discountValue: 5000 },
  ] });
  const { priceCheckout } = await import("./checkout-pricing");
  const cart = { items: [{ productId: "coupon-denial", quantity: 1 }] };
  for (const [couponCode, message] of [["EXPIRED", /expired/], ["MINIMUM", /minimum/], ["ZERO", /at least/]] as const) {
    await expect(priceCheckout(fixture.db, { ...cart, couponCode })).rejects.toThrow(message);
  }
});
