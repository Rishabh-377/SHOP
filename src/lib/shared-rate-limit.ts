import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { prisma } from "./prisma";
import { sessionSecret } from "./session-secret";
import { logger } from "./logger";

export function trustedClient(headers: Pick<Headers, "get">) {
  // Only configure a dedicated header that the ingress overwrites and clients cannot supply directly.
  const name = process.env.SHOP_TRUSTED_CLIENT_HEADER?.toLowerCase();
  if (!name || !/^x-shop-[a-z0-9-]+$/.test(name)) return "shared";
  const address = headers.get(name)?.trim();
  return address && isIP(address) ? address.toLowerCase() : "shared";
}

export async function takeLimit(
  purpose: string, identifier: string, limit: number, seconds: number,
  database: Pick<typeof prisma, "$queryRaw" | "$executeRaw"> = prisma, now = Math.floor(Date.now() / 1000),
) {
  const key = createHmac("sha256", sessionSecret).update(JSON.stringify([purpose, identifier])).digest("hex");
  try {
    await database.$executeRaw`DELETE FROM request_limits WHERE "key" IN (
      SELECT "key" FROM request_limits WHERE expires_at <= ${now} ORDER BY expires_at LIMIT 64
    )`;
    const rows = await database.$queryRaw<Array<{ count: number }>>`
      INSERT INTO request_limits ("key", "count", expires_at) VALUES (${key}, 1, ${now + seconds})
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE WHEN request_limits.expires_at <= ${now} THEN 1 ELSE request_limits."count" + 1 END,
        expires_at = CASE WHEN request_limits.expires_at <= ${now} THEN ${now + seconds} ELSE request_limits.expires_at END
      WHERE request_limits.expires_at <= ${now} OR request_limits."count" < ${limit}
      RETURNING "count"`;
    return rows.length === 1;
  } catch {
    logger.warn("request_limit_unavailable", { purpose });
    return false;
  }
}
