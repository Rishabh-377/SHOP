import { createDatabaseAdapter } from "../../scripts/prisma-adapter.cjs";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaClient } from "@/generated/prisma/client";
import Stripe from "stripe";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { POST } from "@/app/api/webhooks/stripe/route";
import { processPaymentEvent } from "./payment-reconciliation";

const fixture = vi.hoisted(() => ({ db: null as unknown as PrismaClient, userId: null as string | null }));
vi.mock("./prisma", () => ({ get prisma() { return fixture.db; } }));
vi.mock("./auth", () => ({ getCurrentCustomer: async () => fixture.userId ? { userId: fixture.userId } : null }));
vi.mock("./order-access", () => ({ grantGuestOrderAccess: async () => {} }));
const directory = mkdtempSync(join(tmpdir(), "shop-reconcile-"));
const file = join(directory, "test.db");
const postgresUrl = process.env.SHOP_PHASE5C_POSTGRES_URL;
const postgresClient = process.env.SHOP_PHASE5C_POSTGRES_CLIENT;
let secondConnection: PrismaClient;
const stripe = new Stripe("sk_test_reconciliation_fixture");

beforeAll(async () => {
  if (postgresUrl && postgresClient) {
    const Client = createRequire(import.meta.url)(postgresClient).PrismaClient as typeof PrismaClient;
    fixture.db = new Client({ adapter: createDatabaseAdapter(postgresUrl) });
    secondConnection = new Client({ adapter: createDatabaseAdapter(postgresUrl) });
    return;
  }
  writeFileSync(file, "", { flag: "wx" });
  execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "db", "push", "--config", "prisma7.config.ts"], {
    env: { ...process.env, DATABASE_URL: `file:${file}` }, stdio: "ignore",
  });
  fixture.db = new PrismaClient({ adapter: createDatabaseAdapter(`file:${file}`) });
});

afterAll(async () => {
  await fixture.db?.$disconnect();
  await secondConnection?.$disconnect();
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
      id: `pi_${name}`, status: "succeeded", amount: 1200, amount_received: type === "payment_intent.canceled" ? 0 : 1200, currency: "usd",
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

it("requests a webhook retry for an unlinked checkout without logging payment details", async () => {
  await seed("unlink_retry_signal");
  await fixture.db.checkoutAttempt.update({
    where: { id: "unlink_retry_signal" }, data: { paymentIntentId: null },
  });
  const body = JSON.stringify(event("unlink_retry_signal", { client_secret: "never-log-this-client-secret" }));
  const { env } = await import("./env");
  const signature = stripe.webhooks.generateTestHeaderString({ payload: body, secret: env.STRIPE_WEBHOOK_SECRET });
  const deliver = () => POST(new Request("https://shop.example.test/webhook", {
    method: "POST", headers: { "stripe-signature": signature }, body,
  }));
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect((await deliver()).status).toBe(503);
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({
      message: "stripe_webhook_retry",
      context: { eventId: "evt_unlink_retry_signal_1", eventType: "payment_intent.succeeded" },
    });
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/never-log-this|receipt@example.test|Fixture Address/);
    expect(await fixture.db.order.count({ where: { paymentIntentId: "pi_unlink_retry_signal" } })).toBe(0);
    await fixture.db.checkoutAttempt.update({
      where: { id: "unlink_retry_signal" }, data: { paymentIntentId: "pi_unlink_retry_signal" },
    });
    expect((await deliver()).status).toBe(200);
    expect((await deliver()).status).toBe(200);
    expect(await fixture.db.order.count({ where: { paymentIntentId: "pi_unlink_retry_signal" } })).toBe(1);
  } finally { log.mockRestore(); }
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

async function stock(id: string, available: number, reserved: number) {
  expect(await fixture.db.product.findUnique({ where: { id } }))
    .toMatchObject({ inventoryCount: available, reservedCount: reserved });
}

async function prepareStockCart(name: string, quantity = 1) {
  const { priceCheckout } = await import("./checkout-pricing");
  const cart = { items: [{ productId: name, quantity }] };
  const { quoteHash } = await priceCheckout(fixture.db, cart);
  return (attemptId = randomUUID()) => new Request("https://shop.example.test/api/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": name },
    body: JSON.stringify({ ...cart, attemptId, quoteHash }),
  });
}

async function mockedCheckout(handler: (request: Request) => Promise<void>, name: string) {
  const liveStripe = (await import("./stripe")).stripe;
  const create = vi.spyOn(liveStripe.paymentIntents, "create").mockImplementation(async (input) => ({
    ...event(name, { id: `pi_${name}_${input.metadata?.checkoutAttemptId}` }).data.object,
    amount: input.amount, currency: input.currency, metadata: input.metadata,
    client_secret: "fixture-client",
  } as never));
  const request = await prepareStockCart(name);
  try { await handler(request()); } finally { create.mockRestore(); }
}

it("admits only one checkout for the last unit and duplicate requests preserve a single hold", async () => {
  await seed("last_unit", 1);
  const { POST: begin } = await import("@/app/api/checkout/route");
  const initial = await prepareStockCart("last_unit");
  await mockedCheckout(async () => {
    const [first, second] = await Promise.all([begin(initial()), begin(initial())]);
    expect([first.status, second.status].filter((status) => status === 200)).toHaveLength(1);
    await stock("last_unit", 0, 1);
    expect(await fixture.db.stockReservation.count({ where: { productId: "last_unit" } })).toBe(1);
  }, "last_unit");

  await seed("same_request", 2);
  const liveStripe = (await import("./stripe")).stripe;
  const intents = new Map<string, Stripe.PaymentIntent>();
  const create = vi.spyOn(liveStripe.paymentIntents, "create").mockImplementation(async (input, options) => {
    const key = options!.idempotencyKey!;
    const intent = intents.get(key) ?? {
      id: "pi_same_request_new", amount: input.amount, currency: input.currency,
      client_secret: "fixture-client", metadata: input.metadata,
    } as Stripe.PaymentIntent;
    intents.set(key, intent);
    return intent as never;
  });
  const retrieve = vi.spyOn(liveStripe.paymentIntents, "retrieve").mockImplementation(async () => (
    [...intents.values()][0] as never
  ));
  try {
    const request = await prepareStockCart("same_request");
    const browserKey = randomUUID();
    const results = await Promise.all([begin(request(browserKey)), begin(request(browserKey))]);
    expect(results.some((response) => response.status === 200)).toBe(true);
    expect((await begin(request(browserKey))).status).toBe(200);
    expect(intents.size).toBe(1);
    await stock("same_request", 1, 1);
  } finally { create.mockRestore(); retrieve.mockRestore(); }
}, 20_000);

it("rolls back every allocation when a multi-product reservation runs out of stock", async () => {
  await seed("rollback_a", 2);
  await seed("rollback_b", 0);
  const { reserveStock } = await import("./stock-reservations");
  await expect(fixture.db.$transaction(async (tx) => {
    await reserveStock(tx, "rollback_a", new Date(), {
      lines: [
        { productId: "rollback_a", quantity: 1, priceInCents: 1200 },
        { productId: "rollback_b", quantity: 1, priceInCents: 1200 },
      ],
      subtotal: 2400, discount: 0, tax: 0, shipping: 0, total: 2400, currency: "usd", couponId: null,
    });
  })).rejects.toThrow("Stock changed");
  await stock("rollback_a", 2, 0);
  await stock("rollback_b", 0, 0);
});

it("captures a reserved authenticated purchase exactly once across concurrent events", async () => {
  await seed("capture_hold", 3);
  const customer = await fixture.db.user.create({ data: {
    email: "hold-owner@example.test", role: "CUSTOMER", passwordHash: "unused fixture",
  } });
  fixture.userId = customer.id;
  try {
    await mockedCheckout(async (request) => {
      const { POST: begin } = await import("@/app/api/checkout/route");
      const response = await begin(request);
      expect(response.status).toBe(200);
      const { paymentIntentId } = await response.json();
      const attempt = await fixture.db.checkoutAttempt.findUniqueOrThrow({ where: { paymentIntentId } });
      const paid = event("capture_hold", { id: paymentIntentId, amount: 1600, amount_received: 1600,
        metadata: { checkoutAttemptId: attempt.id } });
      await stock("capture_hold", 2, 1);
      const deliveries = await Promise.allSettled([processPaymentEvent(paid), processPaymentEvent(paid)]);
      if (deliveries.some((delivery) => delivery.status === "rejected")) await processPaymentEvent(paid);
      expect(await fixture.db.order.findUniqueOrThrow({ where: { paymentIntentId } })).toMatchObject({ userId: customer.id });
      expect(await fixture.db.order.count({ where: { paymentIntentId } })).toBe(1);
      expect(await fixture.db.stockReservation.findFirst({ where: { attemptId: attempt.id } }))
        .toMatchObject({ status: "CAPTURED" });
      await stock("capture_hold", 2, 0);
    }, "capture_hold");
  } finally { fixture.userId = null; }
}, 20_000);

it("keeps stock after a thrown or uncertain Stripe creation result and resumes the same attempt", async () => {
  await seed("timeout_hold", 2);
  const { POST: begin } = await import("@/app/api/checkout/route");
  const liveStripe = (await import("./stripe")).stripe;
  const request = await prepareStockCart("timeout_hold");
  const browserKey = randomUUID();
  const create = vi.spyOn(liveStripe.paymentIntents, "create")
    .mockRejectedValueOnce(new Error("Gateway connection timed out"))
    .mockRejectedValueOnce(new Error("Gateway setup failed"))
    .mockImplementation(async (data) => ({
      id: "pi_timeout_hold_new", amount: data.amount, currency: data.currency,
      metadata: data.metadata, client_secret: "fixture-client",
    } as never));
  try {
    for (let index = 0; index < 2; index++) {
      expect((await begin(request(browserKey))).status).toBe(503);
      await stock("timeout_hold", 1, 1);
    }
    expect((await begin(request(browserKey))).status).toBe(200);
    expect(new Set(create.mock.calls.map(([, options]) => options?.idempotencyKey)).size).toBe(1);
    await stock("timeout_hold", 1, 1);
  } finally { create.mockRestore(); }
});

it.each(["canceled", "succeeded"] as const)(
  "recovers expired holds across concurrent staff workers when Stripe is %s",
  async (terminal) => {
    const name = `cleanup_${terminal}`;
    await seed(name, 1);
    await mockedCheckout(async (request) => {
      const { POST: begin } = await import("@/app/api/checkout/route");
      const response = await begin(request);
      expect(response.status).toBe(200);
      const { paymentIntentId } = await response.json();
      const attempt = await fixture.db.checkoutAttempt.findUniqueOrThrow({ where: { paymentIntentId } });
      const payload = { id: paymentIntentId, amount: 1600, amount_received: 1600,
        metadata: { checkoutAttemptId: attempt.id } };
      await processPaymentEvent(event(name, { ...payload, status: "requires_payment_method" }, "payment_intent.payment_failed"));
      await stock(name, 0, 1);
      await fixture.db.checkoutAttempt.update({
        where: { id: attempt.id }, data: { reservationExpiresAt: new Date(0), cleanupAfter: new Date(Date.now() + 60_000) },
      });
      await fixture.db.stockReservation.updateMany({
        where: { attemptId: attempt.id }, data: { status: "CANCELLATION_PENDING" },
      });
      const liveStripe = (await import("./stripe")).stripe;
      const retrieve = vi.spyOn(liveStripe.paymentIntents, "retrieve").mockResolvedValue(
        event(name, { ...payload, status: terminal, amount_received: terminal === "canceled" ? 0 : 1600 }).data.object as never);
      try {
        const { cleanExpiredReservations } = await import("./reservation-cleanup");
        expect(await cleanExpiredReservations()).toEqual([]); // Existing worker still holds the lease.
        await fixture.db.checkoutAttempt.update({ where: { id: attempt.id }, data: { cleanupAfter: new Date(0) } });
        await Promise.allSettled([cleanExpiredReservations(), cleanExpiredReservations()]);
        expect(retrieve).toHaveBeenCalledTimes(1);
        await stock(name, terminal === "canceled" ? 1 : 0, 0);
        expect(await fixture.db.stockReservation.findFirst({ where: { attemptId: attempt.id } }))
          .toMatchObject({ status: terminal === "canceled" ? "RELEASED" : "CAPTURED" });
        await processPaymentEvent(event(name, { ...payload, status: terminal, amount_received: terminal === "canceled" ? 0 : 1600 },
          terminal === "canceled" ? "payment_intent.canceled" : "payment_intent.succeeded"));
        await stock(name, terminal === "canceled" ? 1 : 0, 0);
        if (terminal === "canceled") {
          await processPaymentEvent(event(name, payload));
          expect(await fixture.db.paymentReconciliation.findUnique({ where: { paymentIntentId } }))
            .toMatchObject({ reason: "PAYMENT_AFTER_CANCELLATION" });
          expect(await fixture.db.order.findUnique({ where: { paymentIntentId } })).toBeNull();
        }
      } finally { retrieve.mockRestore(); }
    }, name);
  }, 20_000,
);

if (postgresUrl && postgresClient) {
  it("preserves checkout attempts and orders created before the stock migration", async () => {
    expect(await fixture.db.order.findUnique({ where: { id: "migration-order" } })).toMatchObject({ totalAmount: 1200 });
    expect(await fixture.db.checkoutAttempt.findUnique({ where: { id: "migration-attempt" } }))
      .toMatchObject({ reservationExpiresAt: null, status: "OPEN" });
  });

  it("uses separate PostgreSQL connections across a simultaneous last-unit allocation barrier", async () => {
    await seed("pg_barrier", 1);
    await fixture.db.checkoutAttempt.create({ data: {
      id: "pg_barrier_second", snapshot: "{}", quoteHash: "fixture", currency: "usd", totalAmount: 1200,
    } });
    const { reserveStock } = await import("./stock-reservations");
    const pids: number[] = [];
    let unblock!: () => void;
    const bothReady = new Promise<void>((resolve) => { unblock = resolve; });
    const hold = (client: PrismaClient, id: string) => client.$transaction(async (tx) => {
      const [{ pid }] = await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`;
      pids.push(pid);
      if (pids.length === 2) unblock();
      await bothReady;
      await reserveStock(tx, id, new Date(), {
        lines: [{ productId: "pg_barrier", quantity: 1, priceInCents: 1200 }],
        subtotal: 1200, total: 1200, discount: 0, shipping: 0, tax: 0, currency: "usd", couponId: null,
      });
    }, { isolationLevel: "Serializable", timeout: 10_000 });
    const results = await Promise.allSettled([
      hold(fixture.db, "pg_barrier"), hold(secondConnection, "pg_barrier_second"),
    ]);
    expect(new Set(pids).size).toBe(2);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    await stock("pg_barrier", 0, 1);
    await expect(fixture.db.product.update({ where: { id: "pg_barrier" }, data: { inventoryCount: -1 } })).rejects.toThrow();
    await stock("pg_barrier", 0, 1);
  }, 20_000);
}

it("preserves active holds when staff edit the on-hand quantity", async () => {
  await seed("staff_hold", 3);
  await mockedCheckout(async (request) => {
    const { POST: begin } = await import("@/app/api/checkout/route");
    expect((await begin(request)).status).toBe(200);
    const { updateOnHandStock } = await import("./admin-stock");
    const inventoryStaff = await fixture.db.user.create({ data: { email: "inventory-fixture@example.test", role: "ADMIN",
      staffRole: "CATALOG", passwordHash: "unusable-inventory-fixture" } });
    expect(await updateOnHandStock("staff_hold", 0, inventoryStaff.id, "Fixture count", async () => true)).toBe(false);
    await stock("staff_hold", 2, 1);
    expect(await updateOnHandStock("staff_hold", 5, inventoryStaff.id, "Fixture count", async () => true)).toBe(true);
    await stock("staff_hold", 4, 1);
  }, "staff_hold");
});

it("keeps an expired hold when Stripe is processing or a request times out", async () => {
  await seed("processing_hold", 1);
  await mockedCheckout(async (request) => {
    const { POST: begin } = await import("@/app/api/checkout/route");
    const response = await begin(request);
    expect(response.status).toBe(200);
    const { paymentIntentId } = await response.json();
    const attempt = await fixture.db.checkoutAttempt.findUniqueOrThrow({ where: { paymentIntentId } });
    await fixture.db.checkoutAttempt.update({
      where: { id: attempt.id }, data: { reservationExpiresAt: new Date(0) },
    });
    const liveStripe = (await import("./stripe")).stripe;
    const lookup = vi.spyOn(liveStripe.paymentIntents, "retrieve")
      .mockRejectedValueOnce(new Error("Fixture network timeout"))
      .mockResolvedValue(event("processing_hold", {
        id: paymentIntentId, status: "processing", metadata: { checkoutAttemptId: attempt.id },
      }).data.object as never);
    const cancel = vi.spyOn(liveStripe.paymentIntents, "cancel");
    try {
      const { cleanExpiredReservations } = await import("./reservation-cleanup");
      expect(await cleanExpiredReservations()).toContainEqual({ id: attempt.id, outcome: "RETRY_STRIPE" });
      await stock("processing_hold", 0, 1);
      await fixture.db.checkoutAttempt.update({ where: { id: attempt.id }, data: { cleanupAfter: new Date(0) } });
      expect(await cleanExpiredReservations()).toContainEqual({ id: attempt.id, outcome: "PAYMENT_PROCESSING" });
      expect(cancel).not.toHaveBeenCalled();
      await stock("processing_hold", 0, 1);
      // Close this fixture so it does not enter later cleanup batches.
      await processPaymentEvent(event("processing_hold", { id: paymentIntentId, status: "canceled",
        metadata: { checkoutAttemptId: attempt.id } }, "payment_intent.canceled"));
    } finally { lookup.mockRestore(); cancel.mockRestore(); }
  }, "processing_hold");
});

it("denies cleanup API callers without the configured job token", async () => {
  const { POST: cleanup } = await import("@/app/api/internal/reservations/cleanup/route");
  vi.stubEnv("STOCK_CLEANUP_TOKEN", "fixture-only-cleanup-token-not-for-deployment");
  try {
    const response = await cleanup(new Request("https://shop.example.test/api/internal/reservations/cleanup", {
      method: "POST", headers: { Authorization: "Bearer unrelated-fixture" },
    }));
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  } finally { vi.unstubAllEnvs(); }
});

it("records reconciliation alerts with correlation fields and without customer or payment details", async () => {
  const log = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    await processPaymentEvent(event("signal_unknown", { client_secret: "never-log-this-client-secret" }));
    expect(await fixture.db.paymentReconciliation.findUnique({ where: { paymentIntentId: "pi_signal_unknown" } }))
      .toMatchObject({ reason: "UNKNOWN_PAYMENT" });
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({
      message: "payment_reconciliation_required",
      context: { eventId: "evt_signal_unknown_1", paymentIntentId: "pi_signal_unknown", reason: "UNKNOWN_PAYMENT" },
    });
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/never-log-this|receipt@example.test|Fixture Address/);
  } finally { log.mockRestore(); }
});

it("attaches an expired unlinked attempt only after the provider confirms its identity", async () => {
  const name = "staff_intent_recovery";
  await seed(name);
  const expiresAt = new Date(0);
  await fixture.db.$transaction([
    fixture.db.checkoutAttempt.update({ where: { id: name },
      data: { paymentIntentId: null, reservationExpiresAt: expiresAt } }),
    fixture.db.product.update({ where: { id: name }, data: { inventoryCount: 2, reservedCount: 1 } }),
    fixture.db.stockReservation.create({ data: { productId: name, attemptId: name, quantity: 1, expiresAt } }),
  ]);
  const { stripe: provider } = await import("./stripe");
  const { attachExpiredCheckoutIntent } = await import("./reservation-cleanup");
  const verified = event(name, { status: "canceled" }, "payment_intent.canceled").data.object as Stripe.PaymentIntent;
  const retrieve = vi.spyOn(provider.paymentIntents, "retrieve")
    .mockResolvedValueOnce({ ...verified, metadata: { checkoutAttemptId: "unrelated" } } as never)
    .mockResolvedValueOnce({ ...verified, amount: 1 } as never)
    .mockResolvedValue(verified as never);
  try {
    await expect(attachExpiredCheckoutIntent(name, verified.id, async () => true)).rejects.toThrow("association");
    await expect(attachExpiredCheckoutIntent(name, verified.id, async () => true)).rejects.toThrow("payment details");
    expect(await fixture.db.checkoutAttempt.findUniqueOrThrow({ where: { id: name } }))
      .toMatchObject({ paymentIntentId: null, status: "OPEN" });
    await stock(name, 2, 1);
    await attachExpiredCheckoutIntent(name, verified.id, async () => true);
    expect(await fixture.db.checkoutAttempt.findUniqueOrThrow({ where: { id: name } }))
      .toMatchObject({ paymentIntentId: verified.id, status: "CANCELLED" });
    await stock(name, 3, 0);
  } finally { retrieve.mockRestore(); }
});

it("reconciles a signed refund event without changing payment totals or restocking", async () => {
  const name = "refund_observation";
  await seed(name);
  await processPaymentEvent(event(name));
  const body = JSON.stringify({
    ...event(name, {}, "refund.created"),
    data: { object: { id: "re_fixture", payment_intent: `pi_${name}`, amount: 1200, currency: "usd" } },
  });
  const { env } = await import("./env");
  const signature = stripe.webhooks.generateTestHeaderString({ payload: body, secret: env.STRIPE_WEBHOOK_SECRET });
  const { stripe: provider } = await import("./stripe");
  const refund = vi.spyOn(provider.refunds, "retrieve").mockResolvedValue({
    id: "re_fixture", payment_intent: `pi_${name}`, charge: "ch_fixture", status: "succeeded", amount: 1200, currency: "usd",
  } as never);
  const captured = vi.spyOn(provider.paymentIntents, "retrieve").mockResolvedValue({
    ...event(name).data.object,
    latest_charge: { id: "ch_fixture", payment_intent: `pi_${name}`, paid: true, captured: true,
      amount_captured: 1200, currency: "usd", livemode: false },
    livemode: false,
  } as never);
  try {
    const response = await POST(new Request("https://shop.example.test/webhook", {
      method: "POST", headers: { "stripe-signature": signature }, body,
    }));
    expect(response.status).toBe(200);
    expect(await fixture.db.refund.findUniqueOrThrow({ where: { providerRefundId: "re_fixture" } }))
      .toMatchObject({ status: "SUCCEEDED", amount: 1200 });
    expect(await fixture.db.order.findUniqueOrThrow({ where: { paymentIntentId: `pi_${name}` } }))
      .toMatchObject({ paymentStatus: "PAID", totalAmount: 1200 });
    await stock(name, 2, 0);
  } finally { refund.mockRestore(); captured.mockRestore(); }
});

it("captures multiple customer checkouts for the exact remaining quantities", async () => {
  await seed("last_quantities", 3);
  const { POST: begin } = await import("@/app/api/checkout/route");
  const buyers = await Promise.all(["one", "two"].map((name) => fixture.db.user.create({ data: {
    email: `final-${name}@example.test`, role: "CUSTOMER", passwordHash: "unused fixture",
  } })));
  const one = await prepareStockCart("last_quantities", 1);
  const two = await prepareStockCart("last_quantities", 2);
  await mockedCheckout(async () => {
    try {
      const payments = [];
      for (const [index, request] of [one, two].entries()) {
        fixture.userId = buyers[index].id;
        const response = await begin(request());
        expect(response.status).toBe(200);
        const { paymentIntentId } = await response.json();
        const attempt = await fixture.db.checkoutAttempt.findUniqueOrThrow({ where: { paymentIntentId } });
        payments.push(event("last_quantities", {
          id: paymentIntentId, amount: attempt.totalAmount, amount_received: attempt.totalAmount,
          metadata: { checkoutAttemptId: attempt.id },
        }, "payment_intent.succeeded", String(index)));
      }
      await stock("last_quantities", 0, 3);
      const results = await Promise.allSettled(payments.map(processPaymentEvent));
      for (const [index, result] of results.entries()) {
        if (result.status === "rejected") await processPaymentEvent(payments[index]);
      }
      for (const [index, payment] of payments.entries()) {
        const { id } = payment.data.object as Stripe.PaymentIntent;
        expect(await fixture.db.order.findUniqueOrThrow({ where: { paymentIntentId: id }, include: { items: true } }))
          .toMatchObject({ userId: buyers[index].id, items: [{ quantity: index + 1 }] });
      }
      await stock("last_quantities", 0, 0);
    } finally { fixture.userId = null; }
  }, "last_quantities");
}, 20_000);

it("requests cancellation with a stable key and releases only after Stripe returns canceled", async () => {
  const name = "cancel_request";
  await seed(name, 1);
  await mockedCheckout(async (request) => {
    const { POST: begin } = await import("@/app/api/checkout/route");
    const response = await begin(request);
    expect(response.status).toBe(200);
    const { paymentIntentId } = await response.json();
    const attempt = await fixture.db.checkoutAttempt.findUniqueOrThrow({ where: { paymentIntentId } });
    await fixture.db.checkoutAttempt.update({
      where: { id: attempt.id }, data: { reservationExpiresAt: new Date(0) },
    });
    const liveStripe = (await import("./stripe")).stripe;
    const payload = { id: paymentIntentId, metadata: { checkoutAttemptId: attempt.id }, amount_received: 0 };
    const retrieve = vi.spyOn(liveStripe.paymentIntents, "retrieve").mockResolvedValue(
      event(name, { ...payload, status: "requires_payment_method" }).data.object as never);
    const cancel = vi.spyOn(liveStripe.paymentIntents, "cancel").mockImplementation(async (id) => {
      await stock(name, 0, 1);
      expect(id).toBe(paymentIntentId);
      return event(name, { ...payload, status: "canceled" }, "payment_intent.canceled").data.object as never;
    });
    try {
      const { cleanExpiredReservations } = await import("./reservation-cleanup");
      await cleanExpiredReservations();
      expect(cancel).toHaveBeenCalledWith(paymentIntentId, {},
        expect.objectContaining({ idempotencyKey: `shop-cancel-${attempt.id}` }));
      await stock(name, 1, 0);
    } finally { retrieve.mockRestore(); cancel.mockRestore(); }
  }, name);
});

if (postgresUrl && postgresClient) {
  it("retries a real PostgreSQL deadlock without duplicating the rolled-back writes", async () => {
    await seed("deadlock_a", 3);
    await seed("deadlock_b", 3);
    const { stockTransaction } = await import("./stock-transaction");
    let arrived = 0;
    let resume!: () => void;
    const bothLocked = new Promise<void>((resolve) => { resume = resolve; });
    const executions: Record<string, number> = {};
    const adjust = (first: string, second: string) => stockTransaction(async (tx) => {
      executions[first] = (executions[first] ?? 0) + 1;
      await tx.product.update({ where: { id: first }, data: { inventoryCount: { increment: 1 } } });
      if (executions[first] === 1) {
        if (++arrived === 2) resume();
        await bothLocked;
      }
      await tx.product.update({ where: { id: second }, data: { inventoryCount: { increment: 1 } } });
    });

    await Promise.all([adjust("deadlock_a", "deadlock_b"), adjust("deadlock_b", "deadlock_a")]);
    // After a deadlock, the surviving snapshot can also encounter a serialization conflict.
    expect(Object.values(executions).some(count => count > 1)).toBe(true);
    expect(Object.values(executions).every(count => count <= 3)).toBe(true);
    await stock("deadlock_a", 5, 0);
    await stock("deadlock_b", 5, 0);
  }, 20_000);
}
