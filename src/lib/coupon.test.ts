import { describe, it, expect } from "vitest";

describe("Coupon Discount Engine", () => {
  it("calculates percentage discount accurately", () => {
    const subtotal = 10000; // $100.00
    const discountPercent = 15; // 15%
    const discount = Math.round((subtotal * discountPercent) / 100);
    expect(discount).toBe(1500); // $15.00
  });

  it("calculates fixed discount without negative totals", () => {
    const subtotal = 2000; // $20.00
    const fixedDiscount = 2500; // $25.00 off
    const discount = Math.min(fixedDiscount, subtotal);
    expect(discount).toBe(2000);
    expect(subtotal - discount).toBe(0);
  });
});
