import { describe, expect, it, vi } from "vitest";
import { priceCheckoutFrom } from "../checkout-pricing";
import { demoCategories, demoCommerce, demoMetrics, demoPricingSource, demoProduct, demoProducts } from "./catalog";

describe("bundled public catalog", () => {
  it("exposes immutable known products with the same identifiers and artwork as the synthetic seed", () => {
    const hoodie = demoProduct("demo-moss-fleece-hoodie");
    expect(hoodie).toMatchObject({
      id: "demo8d1-demo-moss-fleece-hoodie", priceInCents: 136000, imageUrl: "/demo/hoodie.webp", currency: "inr",
    });
    expect(Object.isFrozen(hoodie)).toBe(true);
    expect(Object.isFrozen(hoodie?.category)).toBe(true);
    expect(Object.isFrozen(demoCommerce.shipping.zones)).toBe(true);
    expect(demoMetrics).toEqual({ products: 56, categories: 8 });
    expect(demoCategories).toHaveLength(8);
    expect(demoProducts({ query: "HOODIE", category: "apparel" })).toEqual([hoodie]);
    expect(demoProducts({ query: "HOODIE", category: "electronics" })).toEqual([]);
  });

  it("prices whole-paise INR amounts through the shared pricing engine and rejects non-fixture products", async () => {
    const items = [{ productId: "demo8d1-demo-moss-fleece-hoodie", quantity: 1 }];
    const destination = { country: "IN", state: "27", postalCode: "400001" } as const;
    const price = await priceCheckoutFrom(demoPricingSource, { items, destination });
    expect(price.snapshot).toMatchObject({ currency: "inr", subtotal: 136000, shipping: 7000, tax: 7150, total: 150150 });
    expect((await priceCheckoutFrom(demoPricingSource, { items, destination })).quoteHash).toBe(price.quoteHash);
    await expect(priceCheckoutFrom(demoPricingSource, {
      items: [{ productId: "operational-product", quantity: 1 }], destination,
    })).rejects.toMatchObject({ status: 404 });
  });

  it("denies Prisma and database adapter access even if a caller passes a database URL", async () => {
    vi.stubEnv("SHOP_ENV", "public-demo");
    try {
      vi.resetModules();
      const { prisma } = await import("../prisma");
      const { createDatabaseAdapter } = await import("../../../scripts/prisma-adapter.cjs");
      expect(() => prisma.product).toThrow("Database access is disabled for the bundled demo.");
      expect(() => createDatabaseAdapter("file::memory:")).toThrow("Database access is disabled for the bundled demo.");
    } finally { vi.unstubAllEnvs(); }
  });
});
