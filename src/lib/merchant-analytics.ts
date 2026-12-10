import { lowStockWhere } from "./inventory-queries";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "./prisma";
import { syntheticCommerce } from "./refunds";
import type { ReportingPeriod } from "./reporting-period";

type Amount = bigint | number;
type TrendRow = { day: string; currency: string; count: Amount; amount: Amount };
type MerchRow = { name: string; currency: string; units: Amount; amount: Amount };

function reportDay(column: "o.created_at" | "r.confirmed_at", offsetMinutes: number) {
  const name = Prisma.raw(column);
  if (!process.env.DATABASE_URL || process.env.DATABASE_URL.startsWith("file:")) {
    const modifier = `${offsetMinutes >= 0 ? "+" : ""}${offsetMinutes} minutes`;
    return Prisma.sql`CASE WHEN typeof(${name}) = 'integer' THEN date(${name} / 1000, 'unixepoch', ${modifier})
      ELSE date(${name}, ${modifier}) END`;
  }
  return Prisma.sql`TO_CHAR(${name} + ${offsetMinutes} * INTERVAL '1 minute', 'YYYY-MM-DD')`;
}

export function reportOrderScope(sample: boolean): Prisma.OrderWhereInput {
  return { orderNumber: sample ? { startsWith: "DEMO-" } : { not: { startsWith: "DEMO-" } } };
}

export async function merchantAnalytics(window: ReportingPeriod, lowStockDefault?: number) {
  const sample = syntheticCommerce();
  const orderDay = reportDay("o.created_at", window.offsetMinutes);
  const refundDay = reportDay("r.confirmed_at", window.offsetMinutes);
  const verified = sample ? Prisma.sql`
      SELECT o.id, o.user_id, o.created_at, 'usd' AS currency, o.total_amount
      FROM orders o WHERE o.order_number LIKE 'DEMO-%' AND o.payment_status = 'PAID'` : Prisma.sql`
      SELECT o.id, o.user_id, o.created_at, a.currency, o.total_amount
      FROM orders o JOIN checkout_attempts a ON a.payment_intent_id = o.payment_intent_id
      WHERE a.status = 'PAID' AND o.payment_status = 'PAID' AND a.total_amount = o.total_amount
        AND (o.order_number IS NULL OR o.order_number NOT LIKE 'DEMO-%')`;
  const scopedOrders = reportOrderScope(sample);
  const dates = { gte: window.from, lt: window.until };
  const where = { ...scopedOrders, createdAt: dates };
  const refundSource = sample ? Prisma.sql`r.source = 'DEMO'` : Prisma.sql`r.source <> 'DEMO'`;

  return prisma.$transaction(async tx => {
    const sales = await tx.$queryRaw<TrendRow[]>(Prisma.sql`
      WITH captures AS (${verified})
      SELECT ${orderDay} AS day, o.currency, COUNT(*) AS count, SUM(o.total_amount) AS amount
      FROM captures o WHERE ${orderDay} BETWEEN ${window.start} AND ${window.end}
      GROUP BY 1, 2 ORDER BY 1, 2`);
    const refunds = await tx.$queryRaw<TrendRow[]>(Prisma.sql`
      WITH captures AS (${verified})
      SELECT ${refundDay} AS day, r.currency, COUNT(*) AS count, SUM(r.amount) AS amount
      FROM refunds r JOIN captures o ON o.id = r.order_id AND o.currency = r.currency
      WHERE ${refundSource} AND r.status = 'SUCCEEDED' AND ${refundDay} BETWEEN ${window.start} AND ${window.end}
      GROUP BY 1, 2 ORDER BY 1, 2`);
    const volume = await tx.$queryRaw<Array<{ day: string; count: Amount }>>(Prisma.sql`
      SELECT ${orderDay} AS day, COUNT(*) AS count FROM orders o
      WHERE ${sample ? Prisma.sql`o.order_number LIKE 'DEMO-%'` : Prisma.sql`(o.order_number IS NULL OR o.order_number NOT LIKE 'DEMO-%')`}
        AND ${orderDay} BETWEEN ${window.start} AND ${window.end} GROUP BY 1 ORDER BY 1`);
    const merchandising = (by: "product" | "category") => {
      const grouping = by === "product" ? Prisma.sql`p.id, p.title` : Prisma.sql`c.id, COALESCE(c.name, 'Uncategorized')`;
      const title = by === "product" ? Prisma.sql`p.title` : Prisma.sql`COALESCE(c.name, 'Uncategorized')`;
      return tx.$queryRaw<MerchRow[]>(Prisma.sql`
        WITH captures AS (${verified})
        SELECT ${title} AS name, o.currency, SUM(i.quantity) AS units,
          SUM(CAST(i.price_at_purchase AS BIGINT) * i.quantity) AS amount
        FROM captures o JOIN order_items i ON i.order_id = o.id
        JOIN products p ON p.id = i.product_id LEFT JOIN categories c ON c.id = p.category_id
        WHERE ${orderDay} BETWEEN ${window.start} AND ${window.end}
        GROUP BY ${grouping}, o.currency ORDER BY units DESC, name, o.currency LIMIT 20`);
    };
    const products = await merchandising("product");
    const categories = await merchandising("category");
    const purchaseFrequency = await tx.$queryRaw<Array<{ count: Amount; customers: Amount }>>(Prisma.sql`
      WITH captures AS (${verified}), frequency AS (
        SELECT COUNT(*) AS count FROM captures o
        WHERE o.user_id IS NOT NULL AND ${orderDay} BETWEEN ${window.start} AND ${window.end} GROUP BY o.user_id
      )
      SELECT CASE WHEN count >= 3 THEN 3 ELSE count END AS count, COUNT(*) AS customers FROM frequency GROUP BY 1 ORDER BY 1`);
    const [orders, pending, delivered, returns, refundRequests, customers, active, low, empty] = await Promise.all([
      tx.order.count({ where }),
      tx.order.count({ where: { ...where, paymentStatus: "PAID", fulfillmentStatus: { in: ["UNFULFILLED", "PROCESSING", "READY_TO_SHIP"] } } }),
      tx.order.count({ where: { ...scopedOrders, fulfillmentStatus: "DELIVERED", deliveredAt: { gte: window.from, lt: window.until } } }),
      tx.returnRequest.count({ where: { order: scopedOrders, createdAt: dates } }),
      tx.refund.count({ where: { source: sample ? "DEMO" : "SHOP", createdAt: dates } }),
      tx.user.count({ where: { role: "CUSTOMER" } }),
      tx.product.count({ where: { isActive: true } }),
      tx.product.count({ where: lowStockWhere(lowStockDefault) }),
      tx.product.count({ where: { isActive: true, inventoryCount: 0 } }),
    ]);
    const currencies = [...new Set([...sales, ...refunds].map(row => row.currency))].sort();
    const totals = currencies.map(currency => {
      const purchases = sales.filter(row => row.currency === currency);
      const gross = purchases.reduce((sum, row) => sum + BigInt(row.amount), 0n);
      const paid = purchases.reduce((sum, row) => sum + Number(row.count), 0);
      const refunded = refunds.filter(row => row.currency === currency).reduce((sum, row) => sum + BigInt(row.amount), 0n);
      return { currency, gross, paid, refunded, net: gross - refunded, average: paid ? (gross + BigInt(paid) / 2n) / BigInt(paid) : 0n };
    });
    return { sample, totals, sales, refunds, volume, products, categories, purchaseFrequency, metrics: {
      orders, paid: totals.reduce((count, row) => count + row.paid, 0), pending, delivered, returns, refundRequests, customers,
      returning: purchaseFrequency.filter(row => Number(row.count) >= 2).reduce((sum, row) => sum + Number(row.customers), 0),
      active, low, empty,
    } };
  }, { isolationLevel: "Serializable" });
}
