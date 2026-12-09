import { describe, it, expect } from "vitest";
import { signAdminToken, verifyAdminToken } from "./admin-session";

describe("JWT Admin Authentication (jose Web Crypto)", () => {
  const sampleAdmin = {
    userId: "user_admin_123",
    email: "admin@shop.internal",
    role: "ADMIN" as const,
    name: "Lead Admin", version: 0,
  };

  it("signs and successfully verifies valid admin token", async () => {
    const token = await signAdminToken(sampleAdmin);
    expect(typeof token).toBe("string");

    const verified = await verifyAdminToken(token);
    expect(verified).not.toBeNull();
    expect(verified?.userId).toBe(sampleAdmin.userId);
    expect(verified?.email).toBe(sampleAdmin.email);
    expect(verified?.role).toBe("ADMIN");
  });

  it("rejects tampered tokens", async () => {
    const token = await signAdminToken(sampleAdmin);
    const tampered = token.slice(0, -5) + "abcde";
    const result = await verifyAdminToken(tampered);
    expect(result).toBeNull();
  });

  it("rejects random non-JWT strings", async () => {
    const result = await verifyAdminToken("invalid.token.structure");
    expect(result).toBeNull();
  });
});
