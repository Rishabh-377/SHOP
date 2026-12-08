import { describe, it, expect } from "vitest";
import { checkRateLimit } from "./rateLimit";

describe("Rate Limiting Utility", () => {
  it("allows requests under the limit", () => {
    const key = `test_rate_key_${Date.now()}`;
    const result1 = checkRateLimit(key, { limit: 3, windowMs: 1000 });
    expect(result1.success).toBe(true);
    expect(result1.remaining).toBe(2);

    const result2 = checkRateLimit(key, { limit: 3, windowMs: 1000 });
    expect(result2.success).toBe(true);
    expect(result2.remaining).toBe(1);
  });

  it("blocks requests exceeding the limit", () => {
    const key = `test_rate_limit_${Date.now()}`;
    checkRateLimit(key, { limit: 2, windowMs: 1000 });
    checkRateLimit(key, { limit: 2, windowMs: 1000 });

    const result3 = checkRateLimit(key, { limit: 2, windowMs: 1000 });
    expect(result3.success).toBe(false);
    expect(result3.remaining).toBe(0);
  });
});
