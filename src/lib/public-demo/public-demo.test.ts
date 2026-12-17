import { afterEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { publicDemoPathAllowed, publicDemoRequested, validatePublicDemo } from "../../../scripts/public-demo-config.cjs";
import { createDemoLimiter, readDemoRequest } from "./security";
import { newDemoSession, openDemoSession, sealDemoSession } from "./session";

function configuration(): NodeJS.ProcessEnv {
  return { NODE_ENV: "production", SHOP_ENV: "public-demo", SHOP_PUBLIC_DEMO: "1",
    SHOP_DISABLE_PAYMENTS: "1", NEXT_PUBLIC_SHOP_DISABLE_PAYMENTS: "1", SHOP_MAIL_TRANSPORT: "disabled",
    SHOP_PUBLIC_DEMO_LOCAL_TEST: "1", DATABASE_URL: "postgresql://fixture:fixture@127.0.0.1:5432/shop_public_demo",
    NEXT_PUBLIC_APP_URL: "http://127.0.0.1:3000", AUTH_SECRET: randomBytes(48).toString("hex") };
}
afterEach(() => vi.unstubAllEnvs());
describe("public demo boundaries", () => {
  it("requires an explicit isolated configuration", () => {
    const env = configuration();
    expect(validatePublicDemo(env).database).toBe("shop_public_demo");
    expect(publicDemoRequested({ SHOP_ENV: "public-demo" })).toBe(true);
    for (const patch of [
      { SHOP_PUBLIC_DEMO: "0" }, { SHOP_DISABLE_PAYMENTS: "0" }, { SHOP_MAIL_TRANSPORT: "https" },
      { STRIPE_SECRET_KEY: "fixture" }, { RAZORPAY_KEY_SECRET: "fixture" }, { RENDER: "true" },
      { DATABASE_URL: "postgresql://fixture:fixture@127.0.0.1:5432/shop_other" },
      { DATABASE_URL: "postgresql://fixture:fixture@127.0.0.1:5432/shop_public_demo?options=bad" },
      { AUTH_SECRET: "short" }, { NEXT_PUBLIC_APP_URL: "https://example.test" },
    ]) expect(() => validatePublicDemo({ ...env, ...patch })).toThrow();
    expect(() => validatePublicDemo({ ...env, SHOP_PUBLIC_DEMO_LOCAL_TEST: "0",
      DATABASE_URL: "postgresql://fixture:fixture@host.example/shop_public_demo?sslmode=require",
      NEXT_PUBLIC_APP_URL: "https://demo.example.test" })).not.toThrow();
  });
  it("denies operational routes, actions and unsafe methods", () => {
    for (const path of ["/admin", "/account", "/orders/123", "/api/checkout", "/api/webhooks/stripe", "/api/internal/commerce-maintenance"])
      for (const method of ["GET", "POST"]) expect(publicDemoPathAllowed(path, method)).toBe(false);
    expect(publicDemoPathAllowed("/checkout", "POST", true)).toBe(false);
    expect(publicDemoPathAllowed("/api/public-demo/checkout", "POST")).toBe(true);
    expect(publicDemoPathAllowed("/api/public-demo/checkout", "DELETE")).toBe(false);
    expect(publicDemoPathAllowed("/products/demo-product", "GET")).toBe(true);
  });
  it("encrypts sessions, rejects tampering and isolates visitors", async () => {
    vi.stubEnv("AUTH_SECRET", randomBytes(48).toString("hex"));
    const a = newDemoSession(), b = newDemoSession();
    a.brand = { name: "Studio Alpha", tagline: "Sample store", palette: "sage" };
    const token = await sealDemoSession(a);
    expect(token).not.toContain("Studio Alpha");
    expect((await openDemoSession(token))?.id).toBe(a.id);
    expect((await openDemoSession(await sealDemoSession(b)))?.brand).toBeUndefined();
    expect(await openDemoSession(token.slice(0, -4) + "xxxx")).toBeNull();
    vi.stubEnv("AUTH_SECRET", randomBytes(48).toString("hex"));
    expect(await openDemoSession(token)).toBeNull();
  });
  it("bounds per-client and aggregate work with expiry", () => {
    const limit = createDemoLimiter(2, 2, 100);
    expect(limit("a", 0)).toBe(true);
    expect(limit("a", 1)).toBe(true);
    expect(limit("a", 2)).toBe(false);
    expect(limit("b", 3)).toBe(true);
    expect(limit("c", 4)).toBe(false);
    expect(limit("c", 101)).toBe(true);
  });
  it("rejects cross-origin, oversized and malformed requests", async () => {
    for (const [key, value] of Object.entries(configuration())) if (value) vi.stubEnv(key, value);
    const headers = { origin: "http://127.0.0.1:3000", "content-type": "application/json" };
    const request = (body: string, extra = {}) => new Request("http://127.0.0.1:3000/api/public-demo/brand",
      { method: "POST", headers: { ...headers, ...extra }, body });
    await expect(readDemoRequest(request("{}", { origin: "https://other.example" }))).rejects.toMatchObject({ status: 403 });
    await expect(readDemoRequest(request("x".repeat(17000)))).rejects.toMatchObject({ status: 413 });
    await expect(readDemoRequest(request("{"))).rejects.toMatchObject({ status: 400 });
    await expect(readDemoRequest(request('{"ok":true}'))).resolves.toEqual({ ok: true });
  });
});
