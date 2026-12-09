import { createRequire } from "node:module";
import { expect, it } from "vitest";

const { validateStripeConfig, validateDatabaseUrl } = createRequire(import.meta.url)("../../scripts/staging-config.cjs");
const sandboxCredentials = {
  STRIPE_SECRET_KEY: "sk_test_" + "A".repeat(20),
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_test_" + "B".repeat(20),
  STRIPE_WEBHOOK_SECRET: "whsec_" + "C".repeat(20),
};

it("accepts a complete sandbox configuration and excludes unrelated values", () => {
  expect(validateStripeConfig({ ...sandboxCredentials, DATABASE_URL: "ignored" })).toEqual(sandboxCredentials);
});

it.each([
  ["STRIPE_SECRET_KEY", "sk_live_" + "D".repeat(20)],
  ["NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "pk_live_" + "E".repeat(20)],
  ["STRIPE_WEBHOOK_SECRET", ""],
  ["STRIPE_SECRET_KEY", "sk_test_" + "stagingfixtureplaceholder"],
])("rejects an unsafe value for %s", (key, value) => {
  expect(() => validateStripeConfig({ ...sandboxCredentials, [key]: value })).toThrow(key);
});

it("accepts only the dedicated loopback database configuration", () => {
  const target = "postgresql://shop_stage:" + "a".repeat(48) + "@127.0.0.1:55438/shop_staging";
  expect(validateDatabaseUrl(target)).toBe(target);
  for (const rejected of [
    target.replace("127.0.0.1", "postgres.example.test"),
    target.replace("/shop_staging", "/shop_production"),
    target.replace("55438", "5432"),
    target + "?host=postgres.example.test",
    "file:./dev.db",
  ]) {
    expect(() => validateDatabaseUrl(rejected)).toThrow("private loopback database");
  }
});
