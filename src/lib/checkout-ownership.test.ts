import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/checkout/route";

const mocks = vi.hoisted(() => ({ customer: vi.fn(), grant: vi.fn(), create: vi.fn() }));
vi.mock("./auth", () => ({ getCurrentCustomer: mocks.customer }));
vi.mock("./order-access", () => ({ grantGuestOrderAccess: mocks.grant }));
vi.mock("./stripe", () => ({ stripe: { paymentIntents: { create: mocks.create } } }));
vi.mock("./rateLimit", () => ({ checkRateLimit: () => ({ success: true }) }));
vi.mock("./prisma", () => ({
  prisma: { product: { findMany: async () => [{ id: "item", priceInCents: 1200, inventoryCount: 3 }] } },
}));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.create.mockResolvedValue({ id: "pi_fixture_order", client_secret: "fixture-client" });
  mocks.customer.mockResolvedValue(null);
});

const request = (type = "application/json") => new Request("https://shop.example.test/api/checkout", {
  method: "POST",
  headers: { "Content-Type": type },
  body: JSON.stringify({ userId: "other-customer", customerEmail: "other@example.test",
    items: [{ productId: "item", quantity: 1 }] }),
});

it("binds checkout to the authenticated customer ID and preserves database pricing", async () => {
  mocks.customer.mockResolvedValue({ userId: "current-customer" });
  const response = await POST(request());
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(mocks.create.mock.calls[0][0]).toMatchObject({
    amount: 1200, metadata: { shopCustomerId: "current-customer" },
  });
  expect(mocks.grant).not.toHaveBeenCalled();
});

it("grants a guest only the new payment reference and ignores a submitted owner ID", async () => {
  expect((await POST(request())).status).toBe(200);
  expect(mocks.create.mock.calls[0][0].metadata.shopCustomerId).toBe("");
  expect(mocks.grant).toHaveBeenCalledWith("pi_fixture_order");
});

it("rejects a form-compatible content type before creating a payment intent", async () => {
  expect((await POST(request("text/plain"))).status).toBe(415);
  expect(mocks.create).not.toHaveBeenCalled();
});
