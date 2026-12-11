import { randomBytes } from "node:crypto";
import { Secret } from "otpauth";
import { afterEach, expect, it, vi } from "vitest";
import { newMfaSeed, openSeed, provisioningUri, sealSeed, totpStep } from "./staff-mfa-crypto";

afterEach(() => vi.unstubAllEnvs());
const key = () => randomBytes(32).toString("base64");

it("matches SHA-1 TOTP RFC vectors and only accepts the current or preceding step", () => {
  const vector = Secret.fromUTF8("12345678901234567890").base32;
  expect(totpStep(vector, "94287082", 59_000, 8)).toBe(1);
  expect(totpStep(vector, "94287082", 60_000, 8)).toBe(1);
  expect(totpStep(vector, "94287082", 90_000, 8)).toBeNull();
  expect(totpStep(vector, "07081804", 1_111_111_109_000, 8)).toBe(37_037_036);
  expect(totpStep(vector, "abcdef", 30_000)).toBeNull();
  expect(provisioningUri(newMfaSeed(), "owner@example.test")).toMatch(/^otpauth:\/\/totp\//);
});

it("authenticates ciphertext and binds it to the account, purpose and rotation key", () => {
  const old = key();
  vi.stubEnv("SHOP_MFA_ACTIVE_KEY", "first");
  vi.stubEnv("SHOP_MFA_KEYS", JSON.stringify({ first: old }));
  const seed = newMfaSeed();
  const sealed = sealSeed(seed, "owner", "pending");
  expect(sealSeed(seed, "owner", "pending")).not.toBe(sealed);
  expect(sealed).not.toContain(seed);
  expect(openSeed(sealed, "owner", "pending")).toBe(seed);
  expect(() => openSeed(sealed, "other", "pending")).toThrow();
  expect(() => openSeed(sealed, "owner", "authenticator")).toThrow();
  const parts = sealed.split(".");
  parts[3] = (parts[3][0] === "A" ? "B" : "A") + parts[3].slice(1);
  expect(() => openSeed(parts.join("."), "owner", "pending")).toThrow();

  vi.stubEnv("SHOP_MFA_ACTIVE_KEY", "second");
  vi.stubEnv("SHOP_MFA_KEYS", JSON.stringify({ first: old, second: key() }));
  expect(sealSeed(seed, "owner", "pending")).toMatch(/^v1.second\./);
  expect(openSeed(sealed, "owner", "pending")).toBe(seed);
  vi.stubEnv("SHOP_MFA_KEYS", JSON.stringify({ first: key(), second: key() }));
  expect(() => openSeed(sealed, "owner", "pending")).toThrow();
  vi.stubEnv("SHOP_MFA_KEYS", "");
  expect(() => sealSeed(seed, "owner", "pending")).toThrow();
});
