import type { StaffGuard } from "./staff-security";
import type { FreshGuard } from "./staff-security";
import { staffAllowed } from "./staff-permissions";
import type { Prisma, Refund } from "@/generated/prisma/client";
import type Stripe from "stripe";
import { localCommercialDemo } from "./local-demo-mode";
import { currencyOf } from "./money";
import { razorpayConfig, razorpayRefundMinimum } from "./razorpay";
import { logger } from "./logger";
import { prisma } from "./prisma";
import { stockTransaction } from "./stock-transaction";

export const committedRefunds = ["REQUESTED", "PENDING", "SUCCEEDED"];
export const refundReasons = ["CUSTOMER_REQUEST", "DUPLICATE", "ORDER_ADJUSTMENT", "RETURN"] as const;
type RefundReason = typeof refundReasons[number];

export const syntheticCommerce = localCommercialDemo;

export async function lockOrder(tx: Prisma.TransactionClient, id: string) {
  // Serialize commerce operations without touching the order's financial snapshot or timestamps.
  return (await tx.$executeRaw`UPDATE orders SET id = id WHERE id = ${id}`) === 1;
}

export async function paymentEvidence(tx: Prisma.TransactionClient, order: {
  id?: string; orderNumber: string | null; paymentIntentId: string | null; paymentStatus: string; totalAmount: number; currency: string | null;
}) {
  if (order.paymentStatus !== "PAID" || order.totalAmount <= 0) return null;
  const currency = currencyOf(order.currency);
  if (!currency) return null;
  if (syntheticCommerce()) return order.orderNumber?.startsWith("DEMO-") && !order.paymentIntentId ? { currency, synthetic: true } : null;
  if (currency === "inr" && order.id && !order.paymentIntentId) {
    const config = razorpayConfig();
    if (!config) return null;
    const evidence = await tx.providerCheckout.findUnique({ where: { orderId: order.id }, include: { attempt: true } });
    if (!evidence?.providerPaymentId || !evidence.providerOrderId || evidence.provider !== "RAZORPAY" ||
        evidence.account !== config.account || evidence.environment !== config.environment || evidence.state !== "CAPTURED" ||
        evidence.capturedAmount !== order.totalAmount || evidence.attempt.status !== "PAID" ||
        evidence.attempt.totalAmount !== order.totalAmount || evidence.attempt.currency !== currency ||
        evidence.attempt.paymentIntentId || order.orderNumber !== "rz_" + evidence.attemptId ||
        await tx.providerPaymentIssue.count({ where: { account: config.account, environment: config.environment,
          attemptId: evidence.attemptId, resolvedAt: null } })) return null;
    return { currency, synthetic: false, razorpayPaymentId: evidence.providerPaymentId };
  }
  if (currency !== "usd" || process.env.SHOP_DISABLE_PAYMENTS === "1" || !order.paymentIntentId) return null;
  const evidence = await tx.checkoutAttempt.findUnique({ where: { paymentIntentId: order.paymentIntentId } });
  if (!evidence || evidence.status !== "PAID" || evidence.totalAmount !== order.totalAmount || evidence.currency !== currency) return null;
  const paymentCase = await tx.paymentReconciliation.findUnique({ where: { paymentIntentId: order.paymentIntentId } });
  if (paymentCase && (await tx.reconciliationReview.findUnique({
    where: { kind_evidenceId: { kind: "PAYMENT", evidenceId: paymentCase.paymentIntentId } },
    select: { status: true },
  }))?.status !== "RESOLVED") return null;
  return { currency: evidence.currency, synthetic: false };
}

async function hasConflictingRefundLedger(tx: Prisma.TransactionClient, orderId: string) {
  return (await tx.$queryRaw<Array<{ found: number }>>`
    SELECT 1 AS found FROM refunds r JOIN orders o ON o.id = r.order_id
    LEFT JOIN provider_checkouts pc ON pc.order_id = o.id
    WHERE o.id = ${orderId} AND r.status IN ('REQUESTED', 'PENDING', 'SUCCEEDED') AND
      (o.currency IS NULL OR r.currency <> o.currency OR
        (pc.provider_payment_id IS NOT NULL AND
          (r.source <> 'RAZORPAY' OR r.razorpay_payment_id IS NULL OR r.razorpay_payment_id <> pc.provider_payment_id)) OR
        (pc.provider_payment_id IS NULL AND (r.razorpay_payment_id IS NOT NULL OR r.source = 'RAZORPAY')) OR
        (r.payment_intent_id IS NULL AND o.payment_intent_id IS NOT NULL) OR
        (r.payment_intent_id IS NOT NULL AND o.payment_intent_id IS NULL) OR r.payment_intent_id <> o.payment_intent_id)
    LIMIT 1`).length > 0;
}

export async function hasUnresolvedRefundException(tx: Prisma.TransactionClient, orderId: string) {
  return (await tx.$queryRaw<Array<{ found: number }>>`
    SELECT 1 AS found FROM refund_exceptions e
    WHERE e.order_id = ${orderId} AND NOT EXISTS (
      SELECT 1 FROM reconciliation_reviews r WHERE r.kind = 'REFUND' AND r.evidence_id = e.key AND r.status = 'RESOLVED'
    ) LIMIT 1`).length > 0 || await hasConflictingRefundLedger(tx, orderId);
}

export async function committedAmount(tx: Prisma.TransactionClient, orderId: string, currency: string) {
  const result = await tx.refund.aggregate({
    where: { orderId, currency, status: { in: committedRefunds } }, _sum: { amount: true },
  });
  return result._sum.amount ?? 0;
}

export async function requestRefund(input: { orderId: string; actor: string; amount: number; reason: RefundReason; key: string }, guard: StaffGuard) {
  if (!Number.isSafeInteger(input.amount) || input.amount < 1 || input.amount > 2147483647 ||
      !refundReasons.includes(input.reason) || !/^[a-f0-9-]{36}$/.test(input.key)) return null;
  return stockTransaction(async (tx) => {
    if (!await guard(tx) || !await staffAllowed(tx, input.actor, "refunds.request") ||
        !await lockOrder(tx, input.orderId)) return null;
    const prior = await tx.refund.findUnique({ where: { requestKey: input.key } });
    if (prior) return prior.orderId === input.orderId && prior.requestedBy === input.actor &&
      prior.amount === input.amount && prior.reason === input.reason ? prior : null;
    const order = await tx.order.findUniqueOrThrow({ where: { id: input.orderId } });
    const evidence = await paymentEvidence(tx, order);
    if (!evidence || await hasUnresolvedRefundException(tx, order.id)) return null;
    const remaining = order.totalAmount - (await committedAmount(tx, order.id, evidence.currency) + input.amount);
    if (remaining < 0 || (evidence.razorpayPaymentId &&
        (input.amount < razorpayRefundMinimum || (remaining > 0 && remaining < razorpayRefundMinimum)))) return null;
    const refund = await tx.refund.create({ data: { orderId: order.id, paymentIntentId: order.paymentIntentId,
      requestKey: input.key, amount: input.amount, currency: evidence.currency, reason: input.reason,
      requestedBy: input.actor, source: evidence.synthetic ? "DEMO" : evidence.razorpayPaymentId ? "RAZORPAY" : "SHOP",
      razorpayPaymentId: evidence.razorpayPaymentId,
      razorpayIdempotencyKey: evidence.razorpayPaymentId ? "shop-" + input.key : undefined } });
    await tx.auditLog.create({ data: { userId: input.actor, action: "REFUND_REQUESTED", targetId: refund.id } });
    return refund;
  }, true);
}

export async function approveRefund(id: string, actor: string, guard: FreshGuard) {
  return stockTransaction(async (tx) => {
    if (!await guard(tx) || !await staffAllowed(tx, actor, "refunds.approve")) return null;
    const refund = await tx.refund.findUnique({ where: { id }, include: { order: true } });
    if (!refund || refund.status !== "REQUESTED" || refund.requestedBy === actor || !await lockOrder(tx, refund.orderId)) return null;
    const demo = refund.source === "DEMO" && syntheticCommerce();
    if (!demo && (!["SHOP", "RAZORPAY"].includes(refund.source) || syntheticCommerce())) return null;
    const evidence = await paymentEvidence(tx, refund.order);
    if (refund.paymentIntentId !== refund.order.paymentIntentId || evidence?.currency !== refund.currency ||
        (evidence.razorpayPaymentId ?? null) !== (refund.razorpayPaymentId ?? null) ||
        (refund.source === "RAZORPAY" && (!refund.razorpayIdempotencyKey || refund.amount < razorpayRefundMinimum ||
          !razorpayConfig() || process.env.SHOP_ENABLE_RAZORPAY_TEST_REFUNDS !== "1")) ||
        (refund.source === "RAZORPAY" && await committedAmount(tx, refund.orderId, refund.currency) > refund.order.totalAmount) ||
        await hasUnresolvedRefundException(tx, refund.orderId)) return null;
    const now = new Date();
    const result = await tx.refund.updateMany({ where: { id, status: "REQUESTED" }, data: {
      approvedBy: actor, approvedAt: now, status: demo ? "SUCCEEDED" : "PENDING", confirmedAt: demo ? now : null,
    } });
    if (result.count !== 1) return null;
    await tx.auditLog.create({ data: { userId: actor, action: demo ? "DEMO_REFUND_CONFIRMED" : "REFUND_APPROVED", targetId: id } });
    return tx.refund.findUniqueOrThrow({ where: { id } });
  });
}

export async function rejectRefund(id: string, actor: string, note: string, guard: StaffGuard) {
  if (note.length < 3 || note.length > 300 || /[\u0000-\u001f\u007f]/.test(note)) return false;
  return stockTransaction(async tx => {
    if (!await guard(tx) || !await staffAllowed(tx, actor, "refunds.request")) return false;
    const refund = await tx.refund.findUnique({ where: { id } });
    if (!refund || (refund.source === "DEMO") !== syntheticCommerce() || !await lockOrder(tx, refund.orderId)) return false;
    const result = await tx.refund.updateMany({ where: { id, status: "REQUESTED" }, data: { status: "REJECTED" } });
    if (result.count !== 1) return false;
    await tx.auditLog.create({ data: { userId: actor, action: "REFUND_REQUEST_REJECTED", targetId: id, details: note } });
    return true;
  });
}

const stripeId = (value: { id: string } | string | null | undefined) => typeof value === "string" ? value : value?.id;
export function verifiedCharge(intent: Stripe.PaymentIntent) {
  const charge = intent.latest_charge;
  return intent.status === "succeeded" && intent.amount_received === intent.amount && intent.amount > 0 &&
    charge && typeof charge !== "string" && charge.paid && charge.captured && charge.amount_captured === intent.amount_received &&
    charge.currency === intent.currency && stripeId(charge.payment_intent) === intent.id && charge.livemode === intent.livemode ? charge : null;
}

export async function reconcileRefund(refund: Stripe.Refund, intent: Stripe.PaymentIntent | null, eventId: string) {
  const reference = stripeId(refund.payment_intent) ?? intent?.id ?? null;
  const charge = intent ? verifiedCharge(intent) : null;
  const status = refund.status === "succeeded" ? "SUCCEEDED" :
    refund.status === "failed" || refund.status === "canceled" ? "FAILED" :
    refund.status === "pending" || refund.status === "requires_action" ? "PENDING" : null;
  const issue = await stockTransaction(async (tx) => {
    const order = reference ? await tx.order.findUnique({ where: { paymentIntentId: reference } }) : null;
    if (order) await lockOrder(tx, order.id);
    async function exception(reason: string) {
      const key = `${refund.id}:${reason}`;
      await tx.refundException.upsert({ where: { key }, update: {}, create: { key, providerRefundId: refund.id,
        paymentIntentId: reference, orderId: order?.id, eventId, reason, amount: refund.amount, currency: refund.currency } });
      return reason;
    }
    if (!order) return exception("UNKNOWN_REFUND_PAYMENT");
    const evidence = await paymentEvidence(tx, order);
    if (!intent || intent.id !== reference || !charge || stripeId(refund.charge) !== charge.id ||
        !evidence || evidence.synthetic || intent.amount_received !== order.totalAmount ||
        intent.currency !== evidence.currency || refund.currency !== intent.currency || !status ||
        !Number.isSafeInteger(refund.amount) || refund.amount < 1 || refund.amount > order.totalAmount) {
      return exception("REFUND_EVIDENCE_MISMATCH");
    }
    const byProvider = await tx.refund.findUnique({ where: { providerRefundId: refund.id } });
    const localId = refund.metadata?.shopRefundId;
    const local = localId ? await tx.refund.findUnique({ where: { id: localId } }) : null;
    const previous = byProvider ?? local;
    if ((localId && (!local || local.source !== "SHOP" || !local.approvedAt || (byProvider && byProvider.id !== local.id))) ||
        (previous && (previous.orderId !== order.id || previous.amount !== refund.amount ||
          previous.currency !== refund.currency || previous.paymentIntentId !== reference || (previous.providerRefundId && previous.providerRefundId !== refund.id)))) {
      return exception("REFUND_ASSOCIATION_MISMATCH");
    }
    if (previous?.status === "SUCCEEDED" || previous?.status === "FAILED") {
      return status === "PENDING" || status === previous.status ? undefined : exception("REFUND_STATUS_CONFLICT");
    }
    if (await hasConflictingRefundLedger(tx, order.id)) return exception("REFUND_ASSOCIATION_MISMATCH");
    const committed = await committedAmount(tx, order.id, evidence.currency) - (previous?.amount ?? 0);
    if (status !== "FAILED" && committed + refund.amount > order.totalAmount) {
      return exception("REFUND_EXCEEDS_LOCAL_BALANCE");
    }
    const data = { providerRefundId: refund.id, chargeId: charge.id, status, confirmedAt: status === "PENDING" ? null : new Date() };
    if (previous) await tx.refund.update({ where: { id: previous.id }, data });
    else await tx.refund.create({ data: { ...data, orderId: order.id, paymentIntentId: reference, requestKey: `stripe:${refund.id}`,
      amount: refund.amount, currency: refund.currency, reason: "EXTERNAL", source: "STRIPE" } });
    return status === "FAILED" ? "REFUND_FAILED" : undefined;
  }, true);
  if (issue) logger.warn("refund_attention_required", { reason: issue });
}

export async function claimRefundExecution(id: string, now: Date) {
  return stockTransaction(async (tx) => {
    const refund = await tx.refund.findUnique({ where: { id } });
    if (!refund || refund.source !== "SHOP" || refund.status !== "PENDING" ||
        !refund.approvedBy || !refund.paymentIntentId || !await lockOrder(tx, refund.orderId)) return null;
    const blocked = await hasUnresolvedRefundException(tx, refund.orderId);
    const result = await tx.refund.updateMany({ where: { id, status: "PENDING", OR: [{ retryAfter: null }, { retryAfter: { lte: now } }] },
      data: { firstAttemptAt: blocked ? refund.firstAttemptAt : refund.firstAttemptAt ?? now,
        retryAfter: new Date(now.getTime() + (blocked ? 900_000 : 120_000)) } });
    return result.count === 1 && !blocked ? tx.refund.findUnique({ where: { id } }) : null;
  });
}

export async function markRefundException(refund: Refund, reason: string) {
  const key = `${refund.id}:${reason}`;
  await prisma.refundException.upsert({ where: { key }, update: {}, create: { key, providerRefundId: refund.providerRefundId ?? "unconfirmed",
    paymentIntentId: refund.paymentIntentId, orderId: refund.orderId, eventId: "operator-recovery",
    reason, amount: refund.amount, currency: refund.currency } });
  logger.warn("refund_attention_required", { reason });
}
