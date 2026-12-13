import { prisma } from "./prisma";
import { syntheticCommerce } from "./refunds";

export async function financialSummary() {
  const sample = syntheticCommerce();
  return prisma.$transaction(async (tx) => {
    const captures: { currency: string; amount: bigint | number }[] = sample ? await tx.$queryRaw`
      SELECT currency, SUM(total_amount) AS amount FROM orders
      WHERE order_number LIKE 'DEMO-%' AND payment_status = 'PAID' AND currency IN ('usd', 'inr')
      GROUP BY currency` : await tx.$queryRaw`
      SELECT a.currency, SUM(a.total_amount) AS amount
      FROM checkout_attempts a JOIN orders o ON o.payment_intent_id = a.payment_intent_id
      WHERE a.status = 'PAID' AND o.payment_status = 'PAID' AND a.total_amount = o.total_amount AND a.currency = o.currency
      GROUP BY a.currency`;
    const refunds = await tx.refund.groupBy({ by: ["currency", "status"],
      where: { source: sample ? "DEMO" : { not: "DEMO" }, status: { in: ["REQUESTED", "PENDING", "SUCCEEDED"] } },
      _sum: { amount: true } });
    const pending = sample ? await tx.order.count({ where: { orderNumber: { startsWith: "DEMO-" }, paymentStatus: "PENDING" } }) :
      await tx.checkoutAttempt.count({ where: { status: "OPEN", failedAt: null } });
    const failed = sample ? await tx.order.count({ where: { orderNumber: { startsWith: "DEMO-" }, paymentStatus: "FAILED" } }) :
      await tx.checkoutAttempt.count({ where: { status: "OPEN", failedAt: { not: null } } });
    const totalsByCase = await tx.$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(*) AS count FROM (
        SELECT 'PAYMENT' AS kind, payment_intent_id AS evidence_id FROM payment_reconciliations
        UNION ALL SELECT 'REFUND', key FROM refund_exceptions
      ) evidence WHERE NOT EXISTS (
        SELECT 1 FROM reconciliation_reviews r WHERE r.kind = evidence.kind AND r.evidence_id = evidence.evidence_id AND r.status = 'RESOLVED'
      )`;
    const exceptions = Number(totalsByCase[0]?.count ?? 0);
    const currencies = new Set([...captures, ...refunds].map(({ currency }) => currency));
    const totals = [...currencies].sort().map(currency => {
      const gross = BigInt(captures.find(entry => entry.currency === currency)?.amount ?? 0);
      const successful = BigInt(refunds.find(entry => entry.currency === currency && entry.status === "SUCCEEDED")?._sum.amount ?? 0);
      const outstanding = refunds.filter(entry => entry.currency === currency && entry.status !== "SUCCEEDED")
        .reduce((sum, entry) => sum + BigInt(entry._sum.amount ?? 0), 0n);
      return { currency, gross, successful, outstanding, net: gross - successful };
    });
    return { sample, totals, pending, failed, exceptions };
  }, { isolationLevel: "Serializable" });
}
