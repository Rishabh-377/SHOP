import { describe, it, expect } from "vitest";
import {
  CartItemSchema,
  CheckoutRequestSchema,
  CreateProductSchema,
} from "./validation";

describe("Zod Input Validation Schemas", () => {
  describe("CartItemSchema", () => {
    it("accepts valid item payloads", () => {
      const valid = { productId: "prod_123", quantity: 2 };
      expect(CartItemSchema.safeParse(valid).success).toBe(true);
    });

    it("rejects zero and negative quantities", () => {
      expect(CartItemSchema.safeParse({ productId: "p1", quantity: 0 }).success).toBe(false);
      expect(CartItemSchema.safeParse({ productId: "p1", quantity: -5 }).success).toBe(false);
    });

    it("rejects floating-point quantities", () => {
      expect(CartItemSchema.safeParse({ productId: "p1", quantity: 2.5 }).success).toBe(false);
    });

    it("rejects quantities exceeding limit of 99", () => {
      expect(CartItemSchema.safeParse({ productId: "p1", quantity: 100 }).success).toBe(false);
    });
  });

  describe("CheckoutRequestSchema", () => {
    it("accepts valid checkout payload", () => {
      const valid = {
        items: [{ productId: "p1", quantity: 1 }],
        customerEmail: "customer@example.com",
        shippingInfo: {
          name: "Jane Doe",
          address: "123 Main St",
          city: "New York",
          state: "NY",
          postalCode: "10001",
        },
      };
      expect(CheckoutRequestSchema.safeParse(valid).success).toBe(true);
    });

    it("rejects empty cart checkout", () => {
      const invalid = { items: [] };
      expect(CheckoutRequestSchema.safeParse(invalid).success).toBe(false);
    });

    it("rejects malformed email format", () => {
      const invalid = {
        items: [{ productId: "p1", quantity: 1 }],
        customerEmail: "not-an-email",
      };
      expect(CheckoutRequestSchema.safeParse(invalid).success).toBe(false);
    });
  });

  describe("CreateProductSchema", () => {
    it("validates product creation constraints", () => {
      const valid = {
        title: "Mechanical Keyboard",
        description: "High quality mechanical keyboard with tactile switches.",
        price: 129.99,
        inventoryCount: 15,
        imageUrl: "https://images.unsplash.com/photo-1587829741301",
      };
      expect(CreateProductSchema.safeParse(valid).success).toBe(true);
    });

    it("rejects negative inventory", () => {
      const invalid = {
        title: "Desk Mat",
        description: "Waterproof felt desk pad.",
        price: 29.99,
        inventoryCount: -1,
        imageUrl: "https://example.com/mat.jpg",
      };
      expect(CreateProductSchema.safeParse(invalid).success).toBe(false);
    });
  });
});
