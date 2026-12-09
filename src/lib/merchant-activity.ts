import { Prisma } from "@/generated/prisma/client";
import { prisma } from "./prisma";

export const activityGroups = {
  staff: "Staff", products: "Products", inventory: "Inventory", refunds: "Refunds",
  returns: "Returns", fulfillment: "Fulfillment", settings: "Settings", exports: "Exports",
  reconciliation: "Reconciliation",
} as const;
export type ActivityGroup = keyof typeof activityGroups;

type Row = { key: string; category: ActivityGroup; action: string; actor: string | null; target: string | null; occurred: string };
const limit = 35;

export async function merchantActivity(input: { group?: unknown; query?: unknown; after?: unknown }) {
  const group = Object.keys(activityGroups).find(key => key === input.group) ?? "";
  const query = typeof input.query === "string" ? input.query.trim().slice(0, 90) : "";
  const pattern = `%${query.toLowerCase().replace(/[!%_]/g, "!$&")}%`;
  const after = typeof input.after === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z\|[a-z]+:[\w-]{1,130}$/.test(input.after)
    ? input.after.split("|") : null;
  const occurred = process.env.DATABASE_URL?.startsWith("postgres")
    ? Prisma.sql`TO_CHAR(created_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`
    : Prisma.sql`CASE WHEN typeof(created_at) = 'integer'
      THEN strftime('%Y-%m-%dT%H:%M:%fZ', created_at / 1000.0, 'unixepoch')
      ELSE strftime('%Y-%m-%dT%H:%M:%fZ', created_at) END`;
  const page = await prisma.$queryRaw<Row[]>(Prisma.sql`
    WITH events AS (
      SELECT 'audit:' || id AS key,
        CASE
          WHEN action LIKE 'STAFF_%' THEN 'staff'
          WHEN action LIKE 'PRODUCT_%' OR action LIKE 'CATALOG_%' THEN 'products'
          WHEN action LIKE 'STOCK_%' THEN 'inventory'
          WHEN action LIKE 'REFUND_%' OR action = 'DEMO_REFUND_CONFIRMED' THEN 'refunds'
          WHEN action = 'ORDER_FULFILLMENT_UPDATED' THEN 'fulfillment'
          WHEN action = 'STORE_SETTINGS_UPDATED' THEN 'settings'
          WHEN action = 'BUSINESS_DATA_EXPORTED' THEN 'exports'
        END AS category, action, user_id AS actor, target_id AS target, ${occurred} AS occurred
      FROM audit_logs
      UNION ALL
      SELECT 'return:' || id, 'returns', 'RETURN_' || action, actor_id, return_id, ${occurred}
      FROM return_events WHERE actor_id IS NOT NULL
      UNION ALL
      SELECT 'review:' || id, 'reconciliation', 'RECONCILIATION_' || status, actor_id, NULL, ${occurred}
      FROM reconciliation_review_events
    )
    SELECT key, category, action, actor, target, occurred FROM events
    WHERE category IS NOT NULL AND occurred IS NOT NULL
      ${group ? Prisma.sql`AND category = ${group}` : Prisma.empty}
      ${query ? Prisma.sql`AND (LOWER(action) LIKE ${pattern} ESCAPE '!' OR LOWER(actor) LIKE ${pattern} ESCAPE '!'
        OR LOWER(target) LIKE ${pattern} ESCAPE '!')` : Prisma.empty}
      ${after ? Prisma.sql`AND (occurred < ${after[0]} OR (occurred = ${after[0]} AND key < ${after[1]}))` : Prisma.empty}
    ORDER BY occurred DESC, key DESC LIMIT ${limit + 1}`);
  const last = page[limit - 1];
  return { entries: page.slice(0, limit), query, group, next: page.length > limit ? `${last.occurred}|${last.key}` : null };
}
