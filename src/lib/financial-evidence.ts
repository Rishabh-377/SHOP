import { Prisma } from "@/generated/prisma/client";
import { razorpayConfig } from "./razorpay";

export function paymentReportMode(sample: boolean) {
  return sample ? "SYNTHETIC" : razorpayConfig() ? "RAZORPAY_TEST" : "STRIPE";
}

export function refundReportFilter(sample: boolean): Prisma.RefundWhereInput {
  const config = !sample && razorpayConfig();
  return config ? { source: "RAZORPAY", order: { providerCheckout: { account: config.account, environment: config.environment } } } :
    { source: sample ? "DEMO" : { notIn: ["DEMO", "RAZORPAY"] } };
}

export function financialOrderScope(sample: boolean) {
  const config = !sample && razorpayConfig();
  if (config) return Prisma.sql`EXISTS (SELECT 1 FROM provider_checkouts pc WHERE pc.order_id = o.id
    AND pc.provider = 'RAZORPAY' AND pc.environment = 'TEST' AND pc.account = ${config.account})`;
  return sample ? Prisma.sql`o.order_number LIKE 'DEMO-%'` :
    Prisma.sql`(o.order_number IS NULL OR o.order_number NOT LIKE 'DEMO-%') AND
      NOT EXISTS (SELECT 1 FROM provider_checkouts pc WHERE pc.order_id = o.id)`;
}

export function captureEvidence(sample: boolean) {
  const config = !sample && razorpayConfig();
  const match = config ? Prisma.sql`
    o.currency = 'inr' AND o.payment_intent_id IS NULL AND EXISTS (
      SELECT 1 FROM provider_checkouts pc JOIN checkout_attempts a ON a.id = pc.attempt_id
      WHERE pc.order_id = o.id AND pc.provider = 'RAZORPAY' AND pc.environment = 'TEST' AND pc.account = ${config.account}
        AND pc.state = 'CAPTURED' AND pc.provider_order_id IS NOT NULL AND pc.provider_payment_id IS NOT NULL
        AND pc.captured_amount = o.total_amount AND o.order_number = ('rz_' || pc.attempt_id)
        AND a.currency = 'inr' AND a.total_amount = o.total_amount AND a.status = 'PAID' AND a.payment_intent_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM provider_payment_issues i WHERE i.attempt_id = pc.attempt_id AND i.account = pc.account
          AND i.environment = pc.environment AND i.resolved_at IS NULL AND i.reason NOT LIKE 'REFUND_%'
          AND i.reason <> 'EXTERNAL_REFUND_REVIEW' AND i.reason <> 'PROVIDER_REFUND_FAILED')
    )` : sample ? Prisma.sql`o.payment_intent_id IS NULL AND o.currency IN ('usd', 'inr')` : Prisma.sql`
    o.currency = 'usd' AND EXISTS (
      SELECT 1 FROM checkout_attempts a WHERE a.payment_intent_id = o.payment_intent_id
        AND a.status = 'PAID' AND a.total_amount = o.total_amount AND a.currency = o.currency
    ) AND NOT EXISTS (
      SELECT 1 FROM payment_reconciliations e WHERE e.payment_intent_id = o.payment_intent_id
        AND NOT EXISTS (SELECT 1 FROM reconciliation_reviews v
          WHERE v.kind = 'PAYMENT' AND v.evidence_id = e.payment_intent_id AND v.status = 'RESOLVED')
    )`;
  return Prisma.sql`SELECT o.id, o.user_id, o.created_at, o.currency, o.total_amount, o.payment_intent_id,
      o.discount_amount, o.shipping_amount, o.subtotal_amount, o.financial_snapshot
    FROM orders o WHERE ${financialOrderScope(sample)} AND o.payment_status = 'PAID' AND o.total_amount > 0 AND ${match}`;
}

export function refundRecordScope(sample: boolean) {
  const config = !sample && razorpayConfig();
  if (config) return Prisma.sql`r.source = 'RAZORPAY' AND EXISTS (
    SELECT 1 FROM provider_checkouts pc WHERE pc.order_id = r.order_id AND pc.account = ${config.account} AND pc.environment = 'TEST')`;
  return sample ? Prisma.sql`r.source = 'DEMO'` : Prisma.sql`r.source IN ('SHOP', 'STRIPE')`;
}

// Callers join the refund row r to capture evidence c. Live settled rows require
// the reference and confirmation written by the provider reconciliation path.
function refundEvidence(sample: boolean) {
  const association = paymentReportMode(sample) === "RAZORPAY_TEST" ? Prisma.sql`
    r.payment_intent_id IS NULL AND EXISTS (SELECT 1 FROM provider_checkouts pc
      WHERE pc.order_id = c.id AND pc.provider_payment_id = r.razorpay_payment_id)
    AND ((r.razorpay_idempotency_key IS NOT NULL AND r.status IN ('REQUESTED', 'PENDING')) OR
      (r.provider_refund_id IS NOT NULL AND r.status IN ('PENDING', 'SUCCEEDED')))
    AND NOT EXISTS (SELECT 1 FROM provider_payment_issues i JOIN provider_checkouts pc ON pc.attempt_id = i.attempt_id
      WHERE pc.order_id = c.id AND pc.account = i.account AND pc.environment = i.environment AND i.resolved_at IS NULL
        AND (i.provider_reference = r.id OR i.provider_reference = r.provider_refund_id))` : sample ? Prisma.sql`r.payment_intent_id IS NULL AND r.provider_refund_id IS NULL` : Prisma.sql`
    r.payment_intent_id = c.payment_intent_id
    AND ((r.source = 'SHOP' AND r.status IN ('REQUESTED', 'PENDING')) OR
        (r.status IN ('PENDING', 'SUCCEEDED') AND r.provider_refund_id IS NOT NULL AND r.charge_id IS NOT NULL))
    AND NOT EXISTS (
      SELECT 1 FROM refund_exceptions e WHERE e.provider_refund_id = r.provider_refund_id
        AND NOT EXISTS (SELECT 1 FROM reconciliation_reviews v
          WHERE v.kind = 'REFUND' AND v.evidence_id = e.key AND v.status = 'RESOLVED')
    )`;
  return Prisma.sql`c.id = r.order_id AND c.currency = r.currency AND r.amount > 0 AND r.amount <= c.total_amount
    AND ${refundRecordScope(sample)} AND ${association}
    AND (r.status IN ('REQUESTED', 'PENDING') OR (r.status = 'SUCCEEDED' AND r.confirmed_at IS NOT NULL))`;
}

export function verifiedRefunds(sample: boolean) {
  return Prisma.sql`SELECT r.* FROM refunds r JOIN captures c ON ${refundEvidence(sample)}`;
}

export type RefundLedgerEvidence = "VERIFIED_SETTLED" | "VERIFIED_COMMITMENT" | "NEEDS_RECONCILIATION" | "LEDGER_ONLY";

export async function refundLedgerEvidence(db: Pick<Prisma.TransactionClient, "$queryRaw">, sample: boolean, ids: string[]) {
  if (!ids.length) return new Map<string, RefundLedgerEvidence>();
  const rows = await db.$queryRaw<{ id: string; evidence: RefundLedgerEvidence }[]>(Prisma.sql`
    WITH captures AS (${captureEvidence(sample)})
    SELECT r.id, CASE
      WHEN c.id IS NOT NULL AND r.status = 'SUCCEEDED' THEN 'VERIFIED_SETTLED'
      WHEN c.id IS NOT NULL THEN 'VERIFIED_COMMITMENT'
      WHEN r.status IN ('REQUESTED', 'PENDING', 'SUCCEEDED') THEN 'NEEDS_RECONCILIATION'
      ELSE 'LEDGER_ONLY' END AS evidence
    FROM refunds r LEFT JOIN captures c ON ${refundEvidence(sample)}
    WHERE r.id IN (${Prisma.join(ids)})`);
  return new Map(rows.map(row => [row.id, row.evidence]));
}

export async function captureLedgerEvidence(db: Pick<Prisma.TransactionClient, "$queryRaw">, sample: boolean, ids: string[]) {
  if (!ids.length) return new Set<string>();
  const rows = await db.$queryRaw<{ id: string }[]>(Prisma.sql`
    WITH captures AS (${captureEvidence(sample)})
    SELECT id FROM captures WHERE id IN (${Prisma.join(ids)})`);
  return new Set(rows.map(row => row.id));
}

export async function financialEvidenceExceptions(tx: Pick<Prisma.TransactionClient, "$queryRaw">, sample: boolean) {
  const [counts] = await tx.$queryRaw<{ orders: bigint; refunds: bigint }[]>(Prisma.sql`
    WITH captures AS (${captureEvidence(sample)})
    SELECT
      (SELECT COUNT(*) FROM orders o WHERE ${financialOrderScope(sample)}
        AND (o.payment_status IN ('PAID', 'REFUNDED') OR o.currency IS NULL) AND NOT EXISTS (SELECT 1 FROM captures c WHERE c.id = o.id)) AS orders,
      (SELECT COUNT(*) FROM refunds r WHERE ${refundRecordScope(sample)} AND r.status IN ('REQUESTED', 'PENDING', 'SUCCEEDED')
        AND NOT EXISTS (SELECT 1 FROM captures c WHERE ${refundEvidence(sample)})) AS refunds`);
  return { orders: Number(counts.orders), refunds: Number(counts.refunds) };
}
