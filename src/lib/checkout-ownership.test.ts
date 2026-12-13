import { randomUUID } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/checkout/route";
import { POST as verifyCart } from "@/app/api/cart/verify/route";

const mocks = vi.hoisted(() => ({
  customer: vi.fn(), grant: vi.fn(), stripeCreate: vi.fn(), retrieve: vi.fn(),
  attempt: vi.fn(), save: vi.fn(), link: vi.fn(), products: vi.fn(), reserve: vi.fn(), hold: vi.fn(),
}));
vi.mock("./auth", () => ({ getCurrentCustomer: mocks.customer }));
vi.mock("./order-access", () => ({ grantGuestOrderAccess: mocks.grant }));
vi.mock("./stripe", () => ({ stripe: { paymentIntents: { create: mocks.stripeCreate, retrieve: mocks.retrieve } } }));
vi.mock("./shared-rate-limit", () => ({ takeLimit: async () => true, trustedClient: () => "shared" }));
vi.mock("./prisma", () => {
  const db = {
    product: { findMany: mocks.products, updateMany: mocks.reserve },
    indianCommerceSettings: { findUnique: async () => null },
    stockReservation: { createMany: mocks.hold },
    inventoryMovement: { create: vi.fn() },
    checkoutAttempt: { findUnique: mocks.attempt, create: mocks.save, updateMany: mocks.link },
  };
  return { prisma: { ...db, $transaction: (callback: (tx: typeof db) => unknown) => callback(db) } };
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.products.mockResolvedValue([{ id: "item", title: "Fixture", currency: "usd", priceInCents: 1200, inventoryCount: 3 }]);
  mocks.stripeCreate.mockImplementation(async (input) => ({
    id: "pi_fixture_order", client_secret: "fixture-client", ...input,
  }));
  mocks.save.mockImplementation(async ({ data }) => ({ ...data, createdAt: new Date() }));
  mocks.link.mockResolvedValue({ count: 1 });
  mocks.reserve.mockResolvedValue({ count: 1 });
  mocks.customer.mockResolvedValue(null);
});

const items = [{ productId: "item", quantity: 1, priceInCents: 1 }];
const jsonRequest = (body: unknown, type = "application/json") => new Request("https://shop.example.test/api/checkout", {
  method: "POST", headers: { "Content-Type": type }, body: JSON.stringify(body),
});

async function quote() {
  const response = await verifyCart(jsonRequest({ items }));
  return response.json();
}

async function begin() {
  const { quoteHash } = await quote();
  return POST(jsonRequest({
    attemptId: randomUUID(), quoteHash, userId: "other-customer", customerEmail: "other@example.test",
    totalAmount: 1, currency: "jpy", shipping: 12345, items,
  }));
}

it("binds checkout to the authenticated customer and ignores supplied finances and contact metadata", async () => {
  mocks.customer.mockResolvedValue({ userId: "current-customer" });
  const response = await begin();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  const attempt = mocks.save.mock.calls[0][0].data;
  expect(attempt).toMatchObject({ userId: "current-customer", totalAmount: 1200, currency: "usd" });
  expect(mocks.stripeCreate).toHaveBeenCalledWith({
    amount: 1200, currency: "usd", automatic_payment_methods: { enabled: true },
    metadata: { checkoutAttemptId: attempt.id },
  }, { idempotencyKey: `shop-checkout-${attempt.id}` });
  expect(mocks.save.mock.invocationCallOrder[0]).toBeLessThan(mocks.stripeCreate.mock.invocationCallOrder[0]);
  expect(mocks.grant).not.toHaveBeenCalled();
});

it("grants a guest only the new payment reference and ignores a submitted owner ID", async () => {
  expect((await begin()).status).toBe(200);
  expect(mocks.save.mock.calls[0][0].data.userId).toBeNull();
  expect(mocks.grant).toHaveBeenCalledWith("pi_fixture_order");
});

it("rejects a form-compatible content type before creating a payment intent", async () => {
  expect((await POST(jsonRequest({ items }, "text/plain"))).status).toBe(415);
  expect(mocks.stripeCreate).not.toHaveBeenCalled();
});

it("requires review of a changed price before creating an attempt", async () => {
  const { quoteHash } = await quote();
  mocks.products.mockResolvedValue([{ id: "item", title: "Fixture", currency: "usd", priceInCents: 1300, inventoryCount: 3 }]);
  const response = await POST(jsonRequest({ items, attemptId: randomUUID(), quoteHash }));
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ quote: { total: 1300 } });
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.stripeCreate).not.toHaveBeenCalled();
});

it.each([0, -1, 1.5, 100])("rejects invalid quantity %s", async (quantity) => {
  expect((await verifyCart(jsonRequest({ items: [{ productId: "item", quantity }] }))).status).toBe(400);
});

it("rejects stacking, variants, absent products and excessive duplicate quantities", async () => {
  for (const body of [
    { items, couponCodes: ["A", "B"] },
    { items: [{ productId: "item", variantId: "unsupported", quantity: 1 }] },
    { items: [{ productId: "item", quantity: 60 }, { productId: "item", quantity: 40 }] },
    { items: [] },
  ]) expect((await verifyCart(jsonRequest(body))).status).toBe(400);
  mocks.products.mockResolvedValue([]);
  expect((await verifyCart(jsonRequest({ items }))).status).toBe(404);
});

it("blocks payments in the local demo before creating a hold or contacting Stripe", async () => {
  vi.stubEnv("SHOP_DISABLE_PAYMENTS", "1");
  try {
    const response = await begin();
    expect(response.status).toBe(503);
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.reserve).not.toHaveBeenCalled();
    expect(mocks.stripeCreate).not.toHaveBeenCalled();
    expect(await quote()).toMatchObject({ total: 1200 });
  } finally {
    vi.unstubAllEnvs();
  }
});
