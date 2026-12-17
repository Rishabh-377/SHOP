import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { demoExamplesSchema } from "./examples";
import { readFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const { directUrl } = require("../../../scripts/public-demo-db.cjs") as { directUrl: (value: string, local?: boolean) => URL };
describe("public demo provisioning guard", () => {
  it("accepts only dedicated direct connections", () => {
    expect(directUrl("postgresql://fixture:fixture@127.0.0.1:5432/shop_public_demo", true).pathname).toBe("/shop_public_demo");
    expect(directUrl("postgresql://fixture:fixture@host.example/shop_public_demo?sslmode=require").hostname).toBe("host.example");
    for (const url of [
      "postgresql://fixture:fixture@127.0.0.1:5432/shop_development",
      "postgresql://fixture:fixture@host-pooler.example/shop_public_demo?sslmode=require",
      "postgresql://fixture:fixture@host.example/shop_public_demo?sslmode=disable",
      "postgresql://fixture:fixture@host.example/shop_public_demo?sslmode=require&sslmode=disable",
      "postgresql://fixture:fixture@host.example/shop_public_demo?options=unsafe",
    ]) expect(() => directUrl(url, url.includes("127.0.0.1"))).toThrow();
  });
  it("validates fictional reporting examples without provider evidence", () => {
    const examples: unknown = JSON.parse(readFileSync("scripts/public-demo-examples.json", "utf8"));
    expect(demoExamplesSchema.safeParse(examples).success).toBe(true);
    expect(demoExamplesSchema.safeParse({ ...(examples as object), paymentIntentId: "unexpected" }).success).toBe(false);
  });
});
