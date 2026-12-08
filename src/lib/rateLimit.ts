/**
 * In-memory rate limiter.
 * 
 * IMPORTANT: This rate limiter stores state in process memory.
 * In a multi-instance deployment (e.g., multiple Vercel serverless functions),
 * each instance maintains its own rate limit state independently.
 * 
 * For distributed rate limiting at scale, integrate a shared store such as:
 * - Upstash Redis (recommended for Vercel/serverless)
 * - Redis via @upstash/ratelimit
 * - Cloudflare Workers KV
 * 
 * The current implementation is suitable for:
 * - Single-instance deployments
 * - Development/staging environments
 * - Basic protection against individual-instance abuse
 */
interface RateLimitRecord {
  count: number;
  resetTime: number;
}

const rateLimitMap = new Map<string, RateLimitRecord>();

// Clean up expired records every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [key, record] of rateLimitMap.entries()) {
    if (now > record.resetTime) {
      rateLimitMap.delete(key);
    }
  }
}, 5 * 60 * 1000);

export interface RateLimitOptions {
  limit?: number; // max requests allowed in interval
  windowMs?: number; // window size in milliseconds
}

/**
 * In-memory sliding window rate limiter suitable for public endpoints & auth protection
 */
export function checkRateLimit(
  identifier: string,
  options: RateLimitOptions = {}
): { success: boolean; limit: number; remaining: number; reset: number } {
  const limit = options.limit ?? 20; // 20 requests default
  const windowMs = options.windowMs ?? 60 * 1000; // 1 minute default
  const now = Date.now();

  const record = rateLimitMap.get(identifier);

  if (!record || now > record.resetTime) {
    rateLimitMap.set(identifier, {
      count: 1,
      resetTime: now + windowMs,
    });
    return {
      success: true,
      limit,
      remaining: limit - 1,
      reset: Math.ceil((now + windowMs) / 1000),
    };
  }

  if (record.count >= limit) {
    return {
      success: false,
      limit,
      remaining: 0,
      reset: Math.ceil(record.resetTime / 1000),
    };
  }

  record.count += 1;
  return {
    success: true,
    limit,
    remaining: limit - record.count,
    reset: Math.ceil(record.resetTime / 1000),
  };
}
