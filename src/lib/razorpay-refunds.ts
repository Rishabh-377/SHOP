import type { Prisma } from "@/generated/prisma/client";
import type { z } from "zod";
import { prisma } from "./prisma";
import { providerPayment, providerRefund, razorpayRefundMinimum, type RazorpayClient, type RazorpayConfig } from "./razorpay";
import { providerIssue, sameProvider } from "./razorpay-checkout";
import { committedAmount, hasUnresolvedRefundException, lockOrder, paymentEvidence } from "./refunds";
import { stockTransaction } from "./stock-transaction";

type VerifiedRefund = z.output<typeof providerRefund>;

export async function reconcileRazorpayRefund(config: RazorpayConfig, client: RazorpayClient, refund: VerifiedRefund) {
  const payment = await client.payment(refund.payment_id);
  await stockTransaction(tx => recordRazorpayRefund(tx, config, refund, payment), true);
}

export async function recordRazorpayRefund(tx: Prisma.TransactionClient, config: RazorpayConfig,
  refund: VerifiedRefund, payment: z.output<typeof providerPayment>, automatic = true) {
  const entry = await tx.providerCheckout.findUnique({ where: { providerPaymentId: refund.payment_id }, include: { order: true, attempt: true } });
  const issue = (reason: string) => providerIssue(tx, config, reason, refund.id, { attemptId: entry?.attemptId,
    providerOrderId: entry?.providerOrderId ?? undefined, amount: refund.amount, currency: refund.currency });
  if (!entry?.order || !sameProvider(config, entry) || entry.provider !== "RAZORPAY" || entry.state !== "CAPTURED" ||
      entry.attempt.status !== "PAID" || entry.attempt.currency !== "inr" ||
      entry.attempt.totalAmount !== entry.order.totalAmount || !payment.captured || !["captured", "refunded"].includes(payment.status) ||
      payment.order_id !== entry.providerOrderId || payment.id !== refund.payment_id || payment.currency !== "INR" ||
      payment.amount !== entry.capturedAmount || payment.amount !== entry.order.totalAmount || entry.order.currency !== "inr" ||
      refund.currency !== "INR" || refund.amount < 1 || refund.amount > payment.amount ||
      (refund.status === "processed" && payment.amount_refunded < refund.amount)) return issue("REFUND_EVIDENCE_MISMATCH");
  if (!await lockOrder(tx, entry.order.id)) return issue("REFUND_ORDER_MISSING");
  const byProvider = await tx.refund.findUnique({ where: { providerRefundId: refund.id } });
  const localId = Array.isArray(refund.notes) ? undefined : refund.notes.shop_refund;
  const local = localId ? await tx.refund.findUnique({ where: { id: localId } }) : null;
  const previous = byProvider ?? local;
  const status = { pending: "PENDING", processed: "SUCCEEDED", failed: "FAILED" }[refund.status];
  if ((localId && (!local?.approvedBy || local.approvedBy === local.requestedBy || !local.razorpayIdempotencyKey ||
        local.razorpayIdempotencyKey.slice(0, 40) !== refund.receipt || (byProvider && byProvider.id !== local.id))) ||
      (previous && (previous.source !== "RAZORPAY" || previous.orderId !== entry.order.id || previous.currency !== "inr" ||
        previous.amount !== refund.amount || previous.razorpayPaymentId !== payment.id || previous.paymentIntentId ||
        (previous.providerRefundId && previous.providerRefundId !== refund.id)))) return issue("REFUND_ASSOCIATION_MISMATCH");
  if (previous?.status === "SUCCEEDED" || previous?.status === "FAILED") {
    if (status !== "PENDING" && status !== previous.status) await issue("REFUND_TERMINAL_STATE_CONFLICT");
    return;
  }
  if (previous && previous.status !== "PENDING") return issue("REFUND_NOT_APPROVED");
  const committed = await committedAmount(tx, entry.order.id, "inr") - (previous?.amount ?? 0);
  if (status !== "FAILED" && committed + refund.amount > payment.amount) return issue("REFUND_EXCEEDS_COMMITTED_BALANCE");
  const data = { providerRefundId: refund.id, status, confirmedAt: status === "PENDING" ? null : new Date() };
  if (previous) await tx.refund.update({ where: { id: previous.id }, data });
  else {
    // Preserve provider-side activity and require investigation before any further spending.
    await tx.refund.create({ data: { ...data, orderId: entry.order.id, requestKey: "razorpay:" + refund.id,
      razorpayPaymentId: payment.id, currency: "inr", amount: refund.amount, reason: "EXTERNAL", source: "RAZORPAY" } });
    await issue("EXTERNAL_REFUND_REVIEW");
  }
  if (automatic && previous && status !== "PENDING") await tx.providerPaymentIssue.updateMany({
    where: { attemptId: entry.attemptId, account: config.account, environment: config.environment,
      providerReference: previous.id, reason: "REFUND_REQUEST_UNCONFIRMED", resolvedAt: null },
    data: { resolvedAt: new Date(), resolutionReason: "Verified original refund reached a terminal state",
      resolutionEvidence: JSON.stringify({ refundId: refund.id, paymentId: payment.id, amount: refund.amount, currency: refund.currency, status }) },
  });
  await tx.auditLog.create({ data: { action: "RAZORPAY_TEST_REFUND_" + status, targetId: previous?.id ?? refund.id } });
  if (status === "FAILED") await issue("PROVIDER_REFUND_FAILED");
}

export async function fetchRazorpayRefund(config: RazorpayConfig, client: RazorpayClient, id: string) {
  const refund = await client.refund(id);
  if (refund.id !== id) throw new Error("Refund response did not match the requested identifier.");
  await reconcileRazorpayRefund(config, client, refund);
}

export async function executeRazorpayRefund(config: RazorpayConfig, client: RazorpayClient, id: string, now = new Date()) {
  if (process.env.SHOP_ENV === "public-demo" || process.env.SHOP_PUBLIC_DEMO === "1") throw new Error("Refunds are disabled.");
  if (process.env.SHOP_ENABLE_RAZORPAY_TEST_REFUNDS !== "1") return;
  const refund = await stockTransaction(async tx => {
    const row = await tx.refund.findUnique({ where: { id } });
    if (row?.source !== "RAZORPAY" || row.status !== "PENDING" || !row.approvedBy || row.requestedBy === row.approvedBy ||
        !row.razorpayPaymentId || !row.razorpayIdempotencyKey) return null;
    const claim = await tx.refund.updateMany({ where: { id, status: "PENDING", OR: [{ retryAfter: null }, { retryAfter: { lte: now } }] },
      data: { retryAfter: new Date(now.getTime() + 120_000) } });
    return claim.count ? row : null;
  }, true);
  if (!refund?.razorpayPaymentId || !refund.razorpayIdempotencyKey) return;
  const entry = await prisma.providerCheckout.findUnique({ where: { orderId: refund.orderId }, include: { order: true } });
  if (!entry?.order || !sameProvider(config, entry)) return;
  const issue = (reason: string) => providerIssue(prisma, config, reason, id,
    { attemptId: entry.attemptId, providerOrderId: entry.providerOrderId ?? undefined, amount: refund.amount, currency: refund.currency });
  const payment = await client.payment(refund.razorpayPaymentId);
  if (payment.id !== entry.providerPaymentId || payment.order_id !== entry.providerOrderId || !payment.captured ||
      !["captured", "refunded"].includes(payment.status) || payment.currency !== "INR" || payment.amount !== entry.order.totalAmount ||
      payment.amount !== entry.capturedAmount || refund.currency !== "inr") return issue("REFUND_EXECUTION_EVIDENCE_MISMATCH");
  if (refund.providerRefundId) return fetchRazorpayRefund(config, client, refund.providerRefundId);
  const list = await client.refunds(payment.id);
  if (list.items.length >= 100 || list.items.some(item => item.payment_id !== payment.id) ||
      new Set(list.items.map(item => item.id)).size !== list.items.length ||
      list.items.filter(item => item.status === "processed").reduce((sum, item) => sum + item.amount, 0) !== payment.amount_refunded) {
    return issue("REFUND_PROVIDER_HISTORY_INCOMPLETE");
  }
  for (const item of list.items) await stockTransaction(tx => recordRazorpayRefund(tx, config, item, payment), true);
  if (list.items.some(item => !Array.isArray(item.notes) && item.notes.shop_refund === id)) return;
  if (refund.firstAttemptAt) return issue("REFUND_REQUEST_UNCONFIRMED");
  if (payment.status !== "captured" || refund.amount < razorpayRefundMinimum) return issue("REFUND_EXECUTION_EVIDENCE_MISMATCH");
  const approved = await stockTransaction(async tx => {
    if (!await lockOrder(tx, refund.orderId) || await hasUnresolvedRefundException(tx, refund.orderId)) return false;
    const order = await tx.order.findUniqueOrThrow({ where: { id: refund.orderId } });
    const evidence = await paymentEvidence(tx, order);
    if (evidence?.razorpayPaymentId !== payment.id || await committedAmount(tx, order.id, "inr") > order.totalAmount) return false;
    const claim = await tx.refund.updateMany({
      where: { id, status: "PENDING", firstAttemptAt: null, providerRefundId: null }, data: { firstAttemptAt: now },
    });
    return claim.count === 1;
  }, true);
  if (!approved) return;
  try {
    const current = await client.createRefund(payment.id, refund.amount, refund.razorpayIdempotencyKey, refund.id);
    await reconcileRazorpayRefund(config, client, current);
  } catch {
    // Retain the exact provider key. Recover from the authenticated list, never submit a second refund after uncertainty.
    await issue("REFUND_REQUEST_UNCONFIRMED");
  }
}
