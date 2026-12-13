import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { SignJWT } from "jose/jwt/sign";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { loginAdmin, logoutAdmin, toggleProductActive, updateOrderFulfillmentStatus } from "@/app/admin/actions";
import { ADMIN_COOKIE_NAME, LEGACY_ADMIN_COOKIE_NAME } from "./admin-session";
import { getCurrentAdmin, requireAdminPage, signUserToken } from "./auth";
import { getLoginRedirect } from "./login-redirect";
import { CHALLENGE_COOKIE, STAFF_COOKIE, verifier } from "./staff-security";
import { newMfaSeed, sealSeed } from "./staff-mfa-crypto";
import { sessionSecret } from "./session-secret";

const mocks = vi.hoisted(() => {
  const cookies = new Map<string, string>();
  return {
    cookies,
    findUser: vi.fn(),
    createChallenge: vi.fn(),
    findSession: vi.fn(),
    revokeSession: vi.fn(),
    findProduct: vi.fn(),
    updateProduct: vi.fn(),
    findOrder: vi.fn(),
    updateOrder: vi.fn(),
    findAttempt: vi.fn(),
    redirect: vi.fn((path: string) => { throw new Error(`redirect:${path}`); }),
  };
});

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => mocks.cookies.has(name) ? { value: mocks.cookies.get(name) } : undefined,
    set: (name: string, value: string) => mocks.cookies.set(name, value),
    delete: (name: string) => mocks.cookies.delete(name),
  }),
}));

vi.mock("next/navigation", () => ({ redirect: mocks.redirect, notFound: () => { throw new Error("not-found"); } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("./shared-rate-limit", () => ({ takeLimit: async () => true, trustedClient: () => "shared" }));
vi.mock("./audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("./prisma", () => ({
  prisma: {
    $transaction: (fn: (tx: unknown) => unknown) => fn({
      $executeRaw: async () => 1, $queryRaw: async () => [],
      user: { findFirst: mocks.findUser, updateMany: async () => ({ count: 1 }) },
      staffAuthenticator: { findUnique: async () => ({ userId: "admin-test" }) },
      staffChallenge: { deleteMany: async () => ({ count: 0 }), create: mocks.createChallenge },
      staffSession: { updateMany: mocks.revokeSession, findFirst: mocks.findSession,
        findUnique: async () => ({ id: "session-fixture", userId: "admin-test" }) },
      product: { findUnique: mocks.findProduct, update: mocks.updateProduct },
      order: { findUniqueOrThrow: mocks.findOrder, update: mocks.updateOrder },
      refund: { aggregate: async () => ({ _sum: { amount: null } }), findFirst: async () => null },
      checkoutAttempt: { findUnique: mocks.findAttempt }, paymentReconciliation: { findUnique: async () => null },
      fulfillmentEvent: { create: vi.fn() }, auditLog: { create: vi.fn() },
    }),
    merchantSettings: { findUnique: async () => null },
    indianCommerceSettings: { findUnique: async () => null },
    user: { findUnique: mocks.findUser },
    staffSession: { findFirst: mocks.findSession },
    product: { findUnique: mocks.findProduct, update: mocks.updateProduct },
    order: { findUnique: mocks.findOrder, updateMany: mocks.updateOrder },
  },
}));

const admin = { id: "admin-test", email: "admin@example.test", role: "ADMIN" as const, name: "Admin", staffRole: "OWNER", staffVersion: 0, staffDisabledAt: null, staffMustChangePassword: false };
const customer = { id: "customer-test", email: "customer@example.test", role: "CUSTOMER" as const };
const adminPassword = "fixture-admin-password";
const customerPassword = "fixture-customer-password";
const invalid = { error: "Invalid email or administrative password." };
let adminHash: string;
let customerHash: string;

beforeAll(async () => {
  [adminHash, customerHash] = await Promise.all([
    bcrypt.hash(adminPassword, 4),
    bcrypt.hash(customerPassword, 4),
  ]);
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  mocks.cookies.clear();
  vi.stubEnv("SHOP_MFA_ACTIVE_KEY", "fixture");
  vi.stubEnv("SHOP_MFA_KEYS", JSON.stringify({ fixture: randomBytes(32).toString("base64") }));
  mocks.findSession.mockResolvedValue(null);
  mocks.revokeSession.mockResolvedValue({ count: 1 });
  mocks.findUser.mockImplementation(async ({ where }) => {
    if (where.email === admin.email || where.id === admin.id) return { ...admin, passwordHash: adminHash };
    if (where.email === customer.email || where.id === customer.id) {
      return { ...customer, passwordHash: customerHash };
    }
    return null;
  });
  mocks.findProduct.mockResolvedValue({ id: "test-product", title: "Fixture", isActive: true });
  mocks.updateProduct.mockResolvedValue({ id: "test-product", title: "Fixture", isActive: false });
});

function credentials(email?: string, password?: string, from?: string) {
  const data = new FormData();
  if (email !== undefined) data.set("email", email);
  if (password !== undefined) data.set("passcode", password);
  if (from !== undefined) data.set("from", from);
  return data;
}

async function activateAdminSession() {
  const token = randomBytes(32).toString("base64url");
  mocks.cookies.set(STAFF_COOKIE, token);
  const secret = sealSeed(newMfaSeed(), admin.id, "authenticator");
  mocks.findSession.mockImplementation(async ({ where }) => {
    if (where.digest ? where.digest !== verifier("session", token) : where.id !== "session-fixture") return null;
    const user = await mocks.findUser({ where: { id: admin.id } });
    return user ? { id: "session-fixture", version: 0, seenAt: new Date(),
      user: { ...user, staffAuthenticator: { secret } } } : null;
  });
  return token;
}

describe("admin server action authentication", () => {
  it("normalizes the email and signs in the exact administrator", async () => {
    await expect(loginAdmin(null, credentials(" ADMIN@EXAMPLE.TEST ", adminPassword, "/admin/orders")))
      .rejects.toThrow("redirect:/admin/login/verify");
    expect(mocks.findUser).toHaveBeenCalledWith(expect.objectContaining({ where: { email: admin.email } }));
    expect(mocks.createChallenge).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      userId: admin.id, returnTo: "/admin/orders", purpose: "LOGIN",
    }) }));
    expect(mocks.cookies.has(CHALLENGE_COOKIE)).toBe(true);
    expect(await getCurrentAdmin()).toBeNull();
  });

  it.each([
    [admin.email, "incorrect"],
    ["unknown@example.test", adminPassword],
    [customer.email, customerPassword],
    [admin.email, customerPassword],
    [undefined, adminPassword],
    ["invalid-email", adminPassword],
    [admin.email, undefined],
    [admin.email, "🙂".repeat(19)],
  ])("rejects invalid or unauthorized credentials (%s)", async (email, password) => {
    await expect(loginAdmin(null, credentials(email, password))).resolves.toEqual(invalid);
    expect(mocks.cookies.has(STAFF_COOKIE)).toBe(false);
  });

  it("disregards the former shared passphrase", async () => {
    vi.stubEnv("ADMIN_SECRET", "fixture-shared-fallback");
    await expect(loginAdmin(null, credentials(admin.email, "fixture-shared-fallback"))).resolves.toEqual(invalid);
  });

  it("redirects a successful sign-in to the dashboard when the return URL is unsafe", async () => {
    await expect(loginAdmin(null, credentials(admin.email, adminPassword, "https://outside.example")))
      .rejects.toThrow("redirect:/admin/login/verify");
    expect(mocks.createChallenge).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ returnTo: "/admin" }) }));
  });
});

describe("admin authorization", () => {
  it("denies anonymous page and mutation access", async () => {
    await expect(requireAdminPage("/admin/orders", "orders.read")).rejects.toThrow("redirect:/admin/login?");
    await expect(toggleProductActive("test-product")).resolves.toHaveProperty("error");
    expect(mocks.updateProduct).not.toHaveBeenCalled();
  });

  it.each(["missing", "revoked"] as const)("denies access when the administrator is %s", async (state) => {
    await activateAdminSession();
    mocks.findUser.mockResolvedValue(state === "missing" ? null : { ...admin, role: "CUSTOMER" });
    expect(await getCurrentAdmin()).toBeNull();
    await expect(toggleProductActive("test-product")).resolves.toHaveProperty("error");
    expect(mocks.updateProduct).not.toHaveBeenCalled();
  });

  it.each(["legacy", "unversioned", "customer", "expired", "wrong-signature"] as const)("rejects a %s token", async (kind) => {
    const now = Math.floor(Date.now() / 1000);
    let token;
    if (kind === "legacy") {
      token = await new SignJWT({ userId: admin.id, email: admin.email, role: admin.role })
        .setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("14d").sign(sessionSecret);
    } else if (kind === "customer") {
      token = await signUserToken({ userId: customer.id, email: customer.email, role: customer.role });
    } else {
      token = await new SignJWT({ email: admin.email, role: admin.role, ...(kind !== "unversioned" ? { ver: 0 } : {}) })
        .setProtectedHeader({ alg: "HS256" }).setIssuer("shop").setAudience("shop-admin-v2")
        .setSubject(admin.id).setIssuedAt(now - 120).setExpirationTime(now + (kind === "expired" ? -60 : 60))
        .sign(kind !== "wrong-signature" ? sessionSecret : new TextEncoder().encode("fixture-different-signing-secret"));
    }
    mocks.cookies.set(LEGACY_ADMIN_COOKIE_NAME, token);
    mocks.cookies.set(ADMIN_COOKIE_NAME, token);
    mocks.cookies.set(STAFF_COOKIE, token);
    await expect(toggleProductActive("test-product")).resolves.toHaveProperty("error");
    expect(mocks.updateProduct).not.toHaveBeenCalled();
  });

  it("permits an administrator mutation and removes only administrator sessions on logout", async () => {
    await activateAdminSession();
    mocks.cookies.set("shop_customer_jwt", await signUserToken({
      userId: customer.id, email: customer.email, role: customer.role,
    }));
    await requireAdminPage("/admin/products", "products.read");
    await expect(toggleProductActive("test-product")).resolves.toHaveProperty("success", true);
    expect(mocks.updateProduct).toHaveBeenCalledTimes(1);
    await expect(logoutAdmin()).rejects.toThrow("redirect:/admin/login");
    expect(mocks.cookies.has(STAFF_COOKIE)).toBe(false);
    expect(mocks.cookies.has("shop_customer_jwt")).toBe(true);
    await expect(toggleProductActive("test-product")).resolves.toHaveProperty("error");
  });
});

describe("login redirects", () => {
  it.each(["//outside.example", "/\\outside.example", "//[", "/admin/login", "/admin/../account"])(
    "rejects unsafe or inappropriate admin return path %s", (value) => {
      expect(getLoginRedirect(value, "admin")).toBe("/admin");
    },
  );

  it("permits a local customer account path and rejects an external destination", () => {
    expect(getLoginRedirect("/account/orders", "customer")).toBe("/account/orders");
    expect(getLoginRedirect("//outside.example", "customer")).toBe("/account");
  });
});

describe("fulfillment action authorization", () => {
  it("rejects customers before reading or updating orders", async () => {
    mocks.cookies.set("shop_customer_jwt", await signUserToken({
      userId: customer.id, email: customer.email, role: customer.role,
    }));
    await expect(updateOrderFulfillmentStatus("fixture-order", "PROCESSING"))
      .resolves.toHaveProperty("error");
    expect(mocks.findOrder).not.toHaveBeenCalled();
  });

  it("rejects skipping a step and cancellation of a paid order", async () => {
    await activateAdminSession();
    mocks.findOrder.mockResolvedValue({ id: "fixture-order", currency: "usd", paymentIntentId: "pi_fixture", totalAmount: 1200, paymentStatus: "PAID", fulfillmentStatus: "UNFULFILLED" });
    await expect(updateOrderFulfillmentStatus("fixture-order", "SHIPPED")).resolves.toHaveProperty("error");
    await expect(updateOrderFulfillmentStatus("fixture-order", "CANCELLED")).resolves.toHaveProperty("error");
    expect(mocks.updateOrder).not.toHaveBeenCalled();
  });

  it("lets staff advance paid fulfillment with a guarded write", async () => {
    await activateAdminSession();
    mocks.findOrder.mockResolvedValue({ id: "fixture-order", currency: "usd", paymentIntentId: "pi_fixture", totalAmount: 1200, paymentStatus: "PAID", fulfillmentStatus: "UNFULFILLED" });
    mocks.findAttempt.mockResolvedValue({ totalAmount: 1200, currency: "usd", status: "PAID" });
    mocks.updateOrder.mockResolvedValue({ count: 1 });
    await expect(updateOrderFulfillmentStatus("fixture-order", "PROCESSING"))
      .resolves.toEqual({ success: true, status: "PROCESSING" });
    expect(mocks.updateOrder).toHaveBeenCalledWith({
      where: { id: "fixture-order" },
      data: { fulfillmentStatus: "PROCESSING" },
    });
  });
});

it("rejects denied actions and revokes a copied staff token when the account changes", async () => {
  await activateAdminSession();
  mocks.findUser.mockResolvedValue({ ...admin, staffRole: "ANALYST" });
  expect(await getCurrentAdmin("finance.read")).not.toBeNull();
  expect(await getCurrentAdmin("customers.read")).toBeNull();
  await expect(requireAdminPage("/admin/customers", "customers.read")).rejects.toThrow("not-found");
  expect(await toggleProductActive("test-product")).toHaveProperty("error");
  const { confirmRefund } = await import("@/app/admin/refunds/actions");
  const form = new FormData();
  form.set("refundId", "fixture-refund");
  form.set("confirm", "yes");
  expect(await confirmRefund(null, form)).toHaveProperty("error");
  expect(mocks.updateProduct).not.toHaveBeenCalled();
  mocks.findUser.mockResolvedValue({ ...admin, staffVersion: 1 });
  expect(await getCurrentAdmin()).toBeNull();
  mocks.findUser.mockResolvedValue({ ...admin, staffDisabledAt: new Date() });
  expect(await getCurrentAdmin()).toBeNull();
});

it("limits first-login staff to credential activation", async () => {
  await activateAdminSession();
  mocks.findUser.mockResolvedValue({ ...admin, staffMustChangePassword: true });
  expect(await getCurrentAdmin()).toBeNull();
  await expect(requireAdminPage("/admin/orders", "orders.read")).rejects.toThrow("redirect:/admin/login?");
});

it("denies restricted or customer CSV requests at the route entry point", async () => {
  const { GET } = await import("@/app/api/admin/exports/route");
  const url = "http://127.0.0.1/api/admin/exports?type=customers";
  expect((await GET(new Request(url))).status).toBe(404);
  await activateAdminSession();
  mocks.findUser.mockResolvedValue({ ...admin, staffRole: "ANALYST" });
  expect((await GET(new Request(url))).status).toBe(404);
  expect((await GET(new Request("http://127.0.0.1/api/admin/exports?type=sales&period=99"))).status).toBe(400);
});


it("warns when logout clears the browser cookie but cannot confirm database revocation", async () => {
  await activateAdminSession();
  mocks.revokeSession.mockRejectedValueOnce(new Error("fixture database unavailable"));
  await expect(logoutAdmin()).rejects.toThrow("redirect:/admin/login?logout=unconfirmed");
  expect(mocks.cookies.has(STAFF_COOKIE)).toBe(false);
});
