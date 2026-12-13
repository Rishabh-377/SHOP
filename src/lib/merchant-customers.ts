import { Prisma } from "@/generated/prisma/client";
import { prisma } from "./prisma";
import { syntheticCommerce } from "./refunds";

export const customerSegments = {
  all: "All customers",
  new: "Registered in the last 30 days",
  none: "No captured purchases",
  returning: "2 or more captured purchases",
  frequent: "5 or more captured purchases",
  returns: "Opened a return in the last 90 days",
} as const;
type Segment = keyof typeof customerSegments;
type MoneyRow = { user_id: string; currency: string; gross: bigint; refunded: bigint; paid: bigint };
const pageSize = 25;

export function customerQuery(value: unknown) {
  return typeof value === "string" ? value.trim().slice(0, 120) : "";
}

function captures(sample: boolean) {
  return sample ? Prisma.sql`
    SELECT o.id, o.user_id, o.total_amount, o.currency
    FROM orders o WHERE o.user_id IS NOT NULL AND o.order_number LIKE 'DEMO-%'
      AND o.payment_status = 'PAID' AND o.currency IN ('usd', 'inr') AND o.total_amount > 0` : Prisma.sql`
    SELECT o.id, o.user_id, o.total_amount, a.currency
    FROM orders o JOIN checkout_attempts a ON a.payment_intent_id = o.payment_intent_id
    WHERE o.user_id IS NOT NULL AND o.order_number NOT LIKE 'DEMO-%' AND o.total_amount > 0
      AND o.payment_status = 'PAID' AND o.currency IN ('usd', 'inr') AND a.status = 'PAID' AND a.total_amount = o.total_amount AND a.currency = o.currency`;
}

function scopedOrders(sample: boolean) {
  return sample ? Prisma.sql`o.order_number LIKE 'DEMO-%'` : Prisma.sql`o.order_number NOT LIKE 'DEMO-%'`;
}

function since(column: "u.created_at" | "r.created_at", cutoff: Date) {
  const field = Prisma.raw(column);
  if (process.env.DATABASE_URL?.startsWith("postgres")) return Prisma.sql`${field} >= ${cutoff}`;
  return Prisma.sql`(CASE WHEN typeof(${field}) = 'integer' THEN ${field}
    ELSE CAST(strftime('%s', ${field}) AS INTEGER) * 1000 END) >= ${cutoff.getTime()}`;
}

function segmentFilter(segment: Segment, sample: boolean, now: Date) {
  const capturedCount = Prisma.sql`(SELECT COUNT(*) FROM captures c WHERE c.user_id = u.id)`;
  switch (segment) {
    case "new": return Prisma.sql`AND ${since('u.created_at', new Date(now.getTime() - 30 * 86400000))}`;
    case "none": return Prisma.sql`AND ${capturedCount} = 0`;
    case "returning": return Prisma.sql`AND ${capturedCount} >= 2`;
    case "frequent": return Prisma.sql`AND ${capturedCount} >= 5`;
    case "returns": return Prisma.sql`AND EXISTS (
      SELECT 1 FROM orders o JOIN return_requests r ON r.order_id = o.id
      WHERE o.user_id = u.id AND ${scopedOrders(sample)}
        AND ${since('r.created_at', new Date(now.getTime() - 90 * 86400000))})`;
    default: return Prisma.empty;
  }
}

function totals(tx: Prisma.TransactionClient, ids: string[], sample: boolean) {
  return tx.$queryRaw<MoneyRow[]>(Prisma.sql`
    WITH captures AS (${captures(sample)}), paid_orders AS (
      SELECT c.id, c.user_id, c.total_amount, c.currency FROM captures c WHERE c.user_id IN (${Prisma.join(ids)})
    ), confirmed AS (
      SELECT r.order_id, SUM(r.amount) AS amount FROM refunds r JOIN paid_orders c
        ON c.id = r.order_id AND c.currency = r.currency
      WHERE r.status = 'SUCCEEDED' AND r.confirmed_at IS NOT NULL
        AND ${sample ? Prisma.sql`r.source = 'DEMO'` : Prisma.sql`r.source <> 'DEMO'`}
      GROUP BY r.order_id
    )
    SELECT c.user_id, c.currency, SUM(c.total_amount) AS gross, SUM(COALESCE(r.amount, 0)) AS refunded,
      COUNT(*) AS paid FROM paid_orders c LEFT JOIN confirmed r ON r.order_id = c.id
    GROUP BY c.user_id, c.currency ORDER BY c.currency`);
}

const identity = { id: true, name: true, email: true, createdAt: true, emailVerifiedAt: true } as const;

export async function merchantCustomers(input: { query?: unknown; after?: unknown; segment?: unknown }, now = new Date()) {
  const sample = syntheticCommerce();
  const query = customerQuery(input.query);
  const segment = (Object.keys(customerSegments).find(key => key === input.segment) ?? "all") as Segment;
  const after = typeof input.after === "string" && /^[\w-]{1,100}$/.test(input.after) ? input.after : "";
  const filter = query ? Prisma.sql`AND (LOWER(u.email) LIKE LOWER(${`%${query.replace(/[!%_]/g, "!$&")}%`}) ESCAPE '!'
      OR LOWER(u.name) LIKE LOWER(${`%${query.replace(/[!%_]/g, "!$&")}%`}) ESCAPE '!')` : Prisma.empty;
  return prisma.$transaction(async tx => {
    const ids = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      WITH captures AS (${captures(sample)})
      SELECT u.id FROM users u WHERE u.role = 'CUSTOMER' AND u.id > ${after}
      ${filter} ${segmentFilter(segment, sample, now)} ORDER BY u.id LIMIT ${pageSize + 1}`);
    const visible = ids.slice(0, pageSize).map(row => row.id);
    if (!visible.length) return { customers: [], sample, query, segment, next: undefined };
    const people = await tx.user.findMany({
      where: { id: { in: visible }, role: "CUSTOMER" }, orderBy: { id: "asc" }, select: identity,
    });
    const financials = await totals(tx, visible, sample);
    const orderCounts = await tx.$queryRaw<Array<{ user_id: string; count: bigint }>>(Prisma.sql`
      SELECT o.user_id, COUNT(*) AS count FROM orders o
      WHERE o.user_id IN (${Prisma.join(visible)}) AND ${scopedOrders(sample)} GROUP BY o.user_id`);
    return { customers: people.map(person => ({ ...person, totals: financials.filter(row => row.user_id === person.id),
      orderCount: Number(orderCounts.find(row => row.user_id === person.id)?.count ?? 0) })),
      sample, query, segment, next: ids.length > pageSize ? visible.at(-1) : undefined };
  }, { isolationLevel: "Serializable" });
}

export async function merchantCustomer(id: string) {
  const sample = syntheticCommerce();
  return prisma.$transaction(async tx => {
    const customer = await tx.user.findFirst({ where: { id, role: "CUSTOMER" }, select: identity });
    if (!customer) return null;
    const orders = await tx.order.findMany({
      where: { userId: id, orderNumber: sample ? { startsWith: "DEMO-" } : { not: { startsWith: "DEMO-" } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 15,
      select: { id: true, orderNumber: true, paymentStatus: true, fulfillmentStatus: true, createdAt: true,
        _count: { select: { returns: true, refundExceptions: true } },
      },
    });
    return { ...customer, orders, sample, totals: await totals(tx, [id], sample) };
  }, { isolationLevel: "Serializable" });
}
