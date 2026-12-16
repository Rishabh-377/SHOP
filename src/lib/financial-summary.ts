import { razorpayConfig } from "./razorpay";
import { Prisma } from "@/generated/prisma/client";
import { captureEvidence, financialEvidenceExceptions, verifiedRefunds } from "./financial-evidence";
import { prisma } from "./prisma";
import { syntheticCommerce } from "./refunds";

export async function financialSummary() {
  const sample = syntheticCommerce();
  const config = razorpayConfig();
  const providerFilter = config ? { currency: "inr", providerCheckout: { account: config.account, environment: config.environment } } :
    { currency: "usd" };
  return prisma.$transaction(async (tx) => {
    const captures = await tx.$queryRaw<{ currency: string; amount: bigint | number }[]>(Prisma.sql`
      WITH captures AS (${captureEvidence(sample)})
      SELECT currency, SUM(total_amount) AS amount FROM captures GROUP BY currency`);
    const refunds = await tx.$queryRaw<{ currency: string; status: string; amount: bigint | number }[]>(Prisma.sql`
      WITH captures AS (${captureEvidence(sample)}), verified AS (${verifiedRefunds(sample)})
      SELECT currency, status, SUM(amount) AS amount FROM verified GROUP BY currency, status`);
    const unmatched = await financialEvidenceExceptions(tx, sample);
    const pending = sample ? await tx.order.count({ where: { orderNumber: { startsWith: "DEMO-" }, paymentStatus: "PENDING" } }) :
      await tx.checkoutAttempt.count({ where: { ...providerFilter, status: "OPEN", failedAt: null } });
    const failed = sample ? await tx.order.count({ where: { orderNumber: { startsWith: "DEMO-" }, paymentStatus: "FAILED" } }) :
      await tx.checkoutAttempt.count({ where: { ...providerFilter, status: "OPEN", failedAt: { not: null } } });
    const totalsByCase = await tx.$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(*) AS count FROM (
        SELECT 'PAYMENT' AS kind, payment_intent_id AS evidence_id FROM payment_reconciliations
        UNION ALL SELECT 'REFUND', key FROM refund_exceptions
      ) evidence WHERE NOT EXISTS (
        SELECT 1 FROM reconciliation_reviews r WHERE r.kind = evidence.kind AND r.evidence_id = evidence.evidence_id AND r.status = 'RESOLVED'
      )`;
    const exceptions = config ? await tx.providerPaymentIssue.count({ where: { account: config.account,
      environment: config.environment, resolvedAt: null } }) : Number(totalsByCase[0]?.count ?? 0);
    const currencies = new Set([...captures, ...refunds].map(({ currency }) => currency));
    const totals = [...currencies].sort().map(currency => {
      const gross = BigInt(captures.find(entry => entry.currency === currency)?.amount ?? 0);
      const successful = BigInt(refunds.find(entry => entry.currency === currency && entry.status === "SUCCEEDED")?.amount ?? 0);
      const outstanding = refunds.filter(entry => entry.currency === currency && entry.status !== "SUCCEEDED")
        .reduce((sum, entry) => sum + BigInt(entry.amount ?? 0), 0n);
      return { currency, gross, successful, outstanding, net: gross - successful };
    });
    return { sample, totals, pending, failed, exceptions, unmatched };
  }, { isolationLevel: "Serializable" });
}
