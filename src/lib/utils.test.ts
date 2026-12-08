import { describe, it, expect } from "vitest";
import { formatPrice } from "./utils";

describe("formatPrice utility", () => {
  it("formats standard USD currency from cents correctly", () => {
    expect(formatPrice(1999)).toBe("$19.99");
    expect(formatPrice(8900)).toBe("$89.00");
    expect(formatPrice(14500)).toBe("$145.00");
    expect(formatPrice(0)).toBe("$0.00");
  });

  it("handles single-digit and zero cents correctly", () => {
    expect(formatPrice(5)).toBe("$0.05");
    expect(formatPrice(50)).toBe("$0.50");
  });

  it("handles high integer values without floating point distortion", () => {
    expect(formatPrice(123456789)).toBe("$1,234,567.89");
  });
});
