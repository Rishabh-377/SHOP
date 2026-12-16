import { Prisma } from "@/generated/prisma/client";
import { prisma } from "./prisma";
import { type RazorpayClient, type RazorpayConfig } from "./razorpay";
import { matchesOrder, sameProvider } from "./razorpay-checkout";
import { recordRazorpayRefund } from "./razorpay-refunds";
import { committedAmount, lockOrder } from "./refunds";
import { staffAllowed } from "./staff-permissions";
import type { FreshGuard, StaffGuard } from "./staff-security";
import { stockTransaction } from "./stock-transaction";

type Resolution = { key: string; actor: string; reason: string; orderId: string; paymentId: string; refundId?: string };
const refundStates = { failed: "FAILED", processed: "SUCCEEDED" } as const;

export async function resolveRazorpayException(config: RazorpayConfig, client: RazorpayClient, input: Resolution,
  fresh: FreshGuard, session: StaffGuard) {
  const scope = { account: config.account, environment: config.environment };
  const issue = await prisma.providerPaymentIssue.findFirst({ where: { ...scope, key: input.key, resolvedAt: null } });
  if (!issue || input.reason.trim().length < 3 || input.reason.length > 300 ||
      /[\u0000-\u001f\u007f]/.test(input.reason) ||
      (issue.providerOrderId && issue.providerOrderId !== input.orderId)) return false;
  const authorized = await stockTransaction(async tx => {
    if (!await fresh(tx) || !await staffAllowed(tx, input.actor, "reconciliation.write")) return false;
    await tx.auditLog.create({ data: { userId: input.actor, action: "RAZORPAY_EXCEPTION_RECHECK_REQUESTED", targetId: issue.key } });
    return true;
  }, true);
  if (!authorized) return false;

  const event = issue.reason === "WEBHOOK_RETRIES_EXHAUSTED" ?
    await prisma.providerWebhookEvent.findFirst({ where: { ...scope, id: issue.providerReference, processedAt: null } }) : null;
  if (issue.reason === "WEBHOOK_RETRIES_EXHAUSTED" && !event) return false;
  const reference = event?.reference ?? issue.providerReference;
  if ((reference.startsWith("pay_") && reference !== input.paymentId) ||
      (reference.startsWith("rfnd_") && reference !== input.refundId) ||
      (reference.startsWith("order_") && reference !== input.orderId)) return false;

  const [order, payment, history, selected] = await Promise.all([
    client.order(input.orderId), client.payment(input.paymentId), client.refunds(input.paymentId),
    input.refundId ? client.refund(input.refundId) : null,
  ]);
  const attemptId = Array.isArray(order.notes) ? null : order.notes.shop_checkout;
  const verifiedFailedEvent = event?.kind === "payment.failed" && reference === payment.id && payment.status === "failed" &&
    !payment.captured && payment.amount_refunded === 0 && !selected;
  if (order.id !== input.orderId || payment.id !== input.paymentId || payment.order_id !== order.id ||
      order.currency !== "INR" || payment.currency !== "INR" || !attemptId || !/^[a-f0-9]{64}$/.test(attemptId) ||
      (issue.attemptId && issue.attemptId !== attemptId) || payment.amount <= 0 || payment.amount_refunded > payment.amount) return false;
  if (!verifiedFailedEvent && (!payment.captured || !["captured", "refunded"].includes(payment.status) ||
      order.status !== "paid" || order.amount_paid !== payment.amount || order.amount_due !== 0)) return false;

  const items = history.items;
  if (items.length >= 100 || new Set(items.map(item => item.id)).size !== items.length ||
      items.some(item => item.payment_id !== payment.id || item.currency !== "INR" || item.amount < 1 ||
        item.amount > payment.amount || item.status === "pending") ||
      items.filter(item => item.status === "processed").reduce((sum, item) => sum + item.amount, 0) !== payment.amount_refunded) return false;

  if (selected && (selected.id !== input.refundId || !items.some(item => item.id === selected.id &&
      item.status === selected.status && item.payment_id === selected.payment_id && item.amount === selected.amount &&
      item.currency === selected.currency && item.receipt === selected.receipt &&
      JSON.stringify(item.notes) === JSON.stringify(selected.notes)))) return false;

  const refundCase = issue.reason.startsWith("REFUND_") || issue.reason === "PROVIDER_REFUND_FAILED" ||
    issue.reason === "EXTERNAL_REFUND_REVIEW" || event?.kind.startsWith("refund.");
  const unsubmittedReview = issue.reason === "REFUND_PROVIDER_HISTORY_INCOMPLETE" || issue.reason === "REFUND_EXECUTION_EVIDENCE_MISMATCH";
  if (refundCase && !selected && !unsubmittedReview) return false;
  if (issue.reason === "PROVIDER_REFUND_FAILED" && selected?.status !== "failed") return false;
  if (event && event.providerOrderId && event.providerOrderId !== order.id) return false;

  try {
    return await stockTransaction(async tx => {
      if (!await session(tx) || !await staffAllowed(tx, input.actor, "reconciliation.write")) return false;
      // Serialize competing operators against the case, then recheck all local associations.
      const caseLock = await tx.$executeRaw(Prisma.sql`UPDATE provider_payment_issues SET key = key
        WHERE key = ${issue.key} AND resolved_at IS NULL`);
      if (caseLock !== 1) return false;
      const entry = await tx.providerCheckout.findUnique({ where: { attemptId }, include: { attempt: true, order: true } });
      if (!entry || entry.provider !== "RAZORPAY" || !sameProvider(config, entry) || entry.state === "READY" ||
          entry.attempt.currency !== "inr" || entry.attempt.paymentIntentId ||
          !matchesOrder(order, entry, order.amount)) return false;
      if (verifiedFailedEvent) {
        // A failed payment attempt does not establish terminal non-payment of the Razorpay order.
        if (items.length || payment.amount !== entry.attempt.totalAmount || entry.providerPaymentId === payment.id) return false;
      } else if (entry.order && entry.providerPaymentId === payment.id) {
        if (entry.state !== "CAPTURED" || entry.order.paymentStatus !== "PAID" || entry.order.currency !== "inr" ||
            entry.order.paymentIntentId || entry.attempt.status !== "PAID" || entry.attempt.totalAmount !== payment.amount ||
            entry.order.totalAmount !== payment.amount || entry.capturedAmount !== payment.amount ||
            !await lockOrder(tx, entry.order.id)) return false;
        if (refundCase && !event && !reference.startsWith("rfnd_")) {
          const local = await tx.refund.findUnique({ where: { id: reference } });
          if (!local || local.source !== "RAZORPAY" || local.orderId !== entry.order.id || local.currency !== "inr" ||
              local.razorpayPaymentId !== payment.id || local.paymentIntentId || !local.approvedBy ||
              local.requestedBy === local.approvedBy || !local.razorpayIdempotencyKey) return false;
          if (selected) {
            if (selected.amount !== local.amount || (local.providerRefundId && local.providerRefundId !== selected.id) ||
                Array.isArray(selected.notes) || selected.notes.shop_refund !== local.id ||
                selected.receipt !== local.razorpayIdempotencyKey.slice(0, 40)) return false;
          } else if (!unsubmittedReview || local.status !== "PENDING" || local.firstAttemptAt || local.providerRefundId) {
            return false;
          }
        }
        for (const item of items) {
          const before = await tx.refund.findUnique({ where: { providerRefundId: item.id } });
          // Import only the refund selected by the operator. All other effects must already be accounted for.
          if (item.id === selected?.id) {
            if (!before && Array.isArray(item.notes)) return false;
            await recordRazorpayRefund(tx, config, item, payment, false);
          }
          const row = await tx.refund.findUnique({ where: { providerRefundId: item.id } });
          const expected = item.status === "pending" ? null : refundStates[item.status];
          if (!row || row.status !== expected || row.currency !== "inr" || row.paymentIntentId || row.orderId !== entry.order.id ||
              row.razorpayPaymentId !== payment.id || row.amount !== item.amount || row.source !== "RAZORPAY") throw new Error("Refund ledger mismatch.");
        }
        const recorded = await tx.refund.findMany({ where: { orderId: entry.order.id, OR: [
          { providerRefundId: { not: null } }, { status: "PENDING", firstAttemptAt: { not: null } },
        ] }, select: { providerRefundId: true } });
        if (recorded.some(row => !items.some(item => row.providerRefundId === item.id)) ||
            await committedAmount(tx, entry.order.id, "inr") > payment.amount) throw new Error("Unreconciled refund commitment.");
      } else {
        // A late or duplicate capture can be resolved without manufacturing a local order.
        if (!selected || selected.status !== "processed" ||
            payment.status !== "refunded" || payment.amount_refunded !== payment.amount ||
            (!entry.order && entry.attempt.status === "OPEN")) return false;
      }
      const now = new Date();
      const evidence = JSON.stringify({
        account: config.account, environment: config.environment, attemptId, orderId: order.id, paymentId: payment.id,
        amount: payment.amount, currency: payment.currency, paymentStatus: payment.status, amountRefunded: payment.amount_refunded,
        evidenceRefundId: selected?.id, refunds: items.map(({ id, amount, status }) => ({ id, amount, status })),
        webhookId: event?.id, localOrderId: entry.order?.id ?? null,
      });
      await tx.providerPaymentIssue.update({ where: { key: issue.key }, data: {
        resolvedAt: now, resolutionActor: input.actor, resolutionReason: input.reason.trim(), resolutionEvidence: evidence,
      } });
      await tx.auditLog.create({ data: { userId: input.actor, action: "RAZORPAY_EXCEPTION_RESOLVED", targetId: issue.key, details: evidence } });
      if (event) await tx.providerWebhookEvent.updateMany({
        where: { id: event.id, ...scope, processedAt: null }, data: { processedAt: now, retryAt: null },
      });
      return true;
    }, true);
  } catch {
    return false;
  }
}
