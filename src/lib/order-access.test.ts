import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignJWT } from "jose/jwt/sign";
import { findAccessibleOrder, grantGuestOrderAccess } from "./order-access";
import { sessionSecret } from "./session-secret";

const mocks = vi.hoisted(() => ({
  customer: vi.fn(),
  findOrder: vi.fn(),
  jar: new Map<string, string>(),
}));
vi.mock("./auth", () => ({ getCurrentCustomer: mocks.customer }));
vi.mock("./prisma", () => ({ prisma: { order: { findFirst: mocks.findOrder } } }));
vi.mock("next/headers", () => ({ cookies: async () => ({
  get: (name: string) => ({ value: mocks.jar.get(name) }),
  set: (name: string, token: string) => mocks.jar.set(name, token),
}) }));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.jar.clear();
  mocks.customer.mockResolvedValue(null);
  mocks.findOrder.mockResolvedValue(null);
});

describe("order access boundaries", () => {
  it("denies anonymous readers before querying orders", async () => {
    expect(await findAccessibleOrder("an-order-reference")).toBeNull();
    expect(mocks.findOrder).not.toHaveBeenCalled();
  });

  it("uses customer ID for every reference and omits personal fields", async () => {
    mocks.customer.mockResolvedValue({ userId: "customer-a", email: "shared@example.test" });
    await findAccessibleOrder("an-order-reference");
    const query = mocks.findOrder.mock.calls[0][0];
    expect(query.where.OR).toEqual([{
      userId: "customer-a",
      OR: [{ id: "an-order-reference" }, { orderNumber: "an-order-reference" },
        { paymentIntentId: "an-order-reference" }],
    }]);
    for (const field of ["customerEmail", "customerName", "shippingAddress"]) {
      expect(query.select).not.toHaveProperty(field);
    }
  });

  it("allows a matching guest cookie to query only an unowned order", async () => {
    await grantGuestOrderAccess("pi_guest_fixture");
    await findAccessibleOrder("pi_guest_fixture");
    expect(mocks.findOrder.mock.calls[0][0].where).toEqual({
      OR: [{ userId: null, paymentIntentId: "pi_guest_fixture" }],
    });
    mocks.findOrder.mockClear();
    expect(await findAccessibleOrder("pi_unrelated_fixture")).toBeNull();
    expect(mocks.findOrder).not.toHaveBeenCalled();
  });

  it("denies expired guest cookies", async () => {
    const now = Math.floor(Date.now() / 1000);
    mocks.jar.set("shop_guest_order", await new SignJWT({})
      .setProtectedHeader({ alg: "HS256" }).setIssuer("shop")
      .setAudience("shop-guest-order").setSubject("pi_guest_fixture")
      .setIssuedAt(now - 120).setExpirationTime(now - 60).sign(sessionSecret));
    expect(await findAccessibleOrder("pi_guest_fixture")).toBeNull();
    expect(mocks.findOrder).not.toHaveBeenCalled();
  });
});
