import { prisma } from "./prisma";
import { syntheticCommerce } from "./refunds";

export async function financialSummary() {
  const sample = syntheticCommerce();
  return prisma.$transaction(async (tx) => {
    const captures: { currency: string; amount: bigint | number }[] = sample ? [{
      currency: "usd", amount: (await tx.order.aggregate({ where: { orderNumber: { startsWith: "DEMO-" }, paymentStatus: "PAID" },
        _sum: { totalAmount: true } }))._sum.totalAmount ?? 0,
    }] : await tx.$queryRaw`
      SELECT a.currency, SUM(a.total_amount) AS amount
      FROM checkout_attempts a JOIN orders o ON o.payment_intent_id = a.payment_intent_id
      WHERE a.status = 'PAID' AND o.payment_status = 'PAID' AND a.total_amount = o.total_amount
      GROUP BY a.currency`;
    const refunds = await tx.refund.groupBy({ by: ["currency", "status"],
      where: { source: sample ? "DEMO" : { not: "DEMO" }, status: { in: ["REQUESTED", "PENDING", "SUCCEEDED"] } },
      _sum: { amount: true } });
    const pending = sample ? await tx.order.count({ where: { orderNumber: { startsWith: "DEMO-" }, paymentStatus: "PENDING" } }) :
      await tx.checkoutAttempt.count({ where: { status: "OPEN", failedAt: null } });
    const failed = sample ? await tx.order.count({ where: { orderNumber: { startsWith: "DEMO-" }, paymentStatus: "FAILED" } }) :
      await tx.checkoutAttempt.count({ where: { status: "OPEN", failedAt: { not: null } } });
    const exceptions = await tx.paymentReconciliation.count() + await tx.refundException.count();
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
