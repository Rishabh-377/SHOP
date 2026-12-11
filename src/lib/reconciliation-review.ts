import type { FreshGuard } from "./staff-security";
import { staffAllowed } from "./staff-permissions";
import { prisma } from "./prisma";
import { stockTransaction } from "./stock-transaction";
import { stripe } from "./stripe";
import { verifiedCharge } from "./refunds";

export const reviewDecisions = ["ACKNOWLEDGED", "INVESTIGATING", "ESCALATED", "APPROVED", "RESOLVED"] as const;
type Decision = typeof reviewDecisions[number];
type Kind = "PAYMENT" | "REFUND";
const next: Record<string, Decision[]> = {
  OPEN: ["ACKNOWLEDGED", "ESCALATED"], ACKNOWLEDGED: ["INVESTIGATING", "ESCALATED"],
  INVESTIGATING: ["ESCALATED", "APPROVED"], ESCALATED: ["INVESTIGATING"], APPROVED: ["RESOLVED", "INVESTIGATING"],
};
const providerOptions = { timeout: 7000, maxNetworkRetries: 0 };

async function checkProviderEvidence(kind: Kind, evidenceId: string) {
  if (process.env.SHOP_DISABLE_PAYMENTS === "1" || process.env.SHOP_STAGING_FIXTURE === "1") return null;
  if (kind === "PAYMENT") {
    const original = await prisma.paymentReconciliation.findUnique({ where: { paymentIntentId: evidenceId } });
    if (!original?.attemptId) return null;
    const intent = await stripe.paymentIntents.retrieve(evidenceId, { expand: ["latest_charge"] }, providerOptions);
    if (intent.id !== evidenceId || intent.currency !== original.currency) return null;
    if (intent.status === "canceled" && intent.amount_received === 0) {
      const attempt = await prisma.checkoutAttempt.findUnique({ where: { id: original.attemptId } });
      if (attempt?.status !== "CANCELLED" || await prisma.order.count({ where: { paymentIntentId: evidenceId } })) return null;
      return JSON.stringify({ id: intent.id, state: intent.status, captured: 0, currency: intent.currency });
    }
    const charge = verifiedCharge(intent);
    const order = await prisma.order.findUnique({ where: { paymentIntentId: evidenceId } });
    const attempt = await prisma.checkoutAttempt.findUnique({ where: { id: original.attemptId } });
    if (!charge || !order || order.paymentStatus !== "PAID" || order.totalAmount !== intent.amount_received ||
        attempt?.status !== "PAID" || attempt.paymentIntentId !== intent.id || attempt.totalAmount !== intent.amount_received ||
        attempt.currency !== intent.currency || intent.metadata?.checkoutAttemptId !== attempt.id) return null;
    return JSON.stringify({ id: intent.id, state: intent.status, captured: intent.amount_received, currency: intent.currency });
  }
  const original = await prisma.refundException.findUnique({ where: { key: evidenceId } });
  if (!original || !/^re_[A-Za-z0-9_]+$/.test(original.providerRefundId)) return null;
  const refund = await stripe.refunds.retrieve(original.providerRefundId, {}, providerOptions);
  const confirmed = await prisma.refund.findUnique({ where: { providerRefundId: original.providerRefundId } });
  const intentId = typeof refund.payment_intent === "string" ? refund.payment_intent : refund.payment_intent?.id;
  if (!confirmed || confirmed.source === "DEMO" || confirmed.paymentIntentId !== intentId ||
      confirmed.amount !== refund.amount || confirmed.currency !== refund.currency ||
      original.paymentIntentId !== intentId || original.amount !== refund.amount || original.currency !== refund.currency ||
      (confirmed.status === "SUCCEEDED" ? refund.status !== "succeeded" :
        confirmed.status !== "FAILED" || !["failed", "canceled"].includes(refund.status ?? ""))) return null;
  return JSON.stringify({ id: refund.id, state: refund.status, amount: refund.amount, currency: refund.currency });
}

export async function reviewReconciliation(input: { actor: string; kind: Kind; evidenceId: string; decision: Decision; note: string }, guard: FreshGuard) {
  if (!["PAYMENT", "REFUND"].includes(input.kind) || !reviewDecisions.includes(input.decision) ||
      !/^[\w:-]{1,220}$/.test(input.evidenceId) || input.note.length < 3 || input.note.length > 300 ||
      /[\u0000-\u001f\u007f]/.test(input.note)) return false;
  if (!await staffAllowed(prisma, input.actor, "reconciliation.write")) return false;
  const key = `${input.kind}:${input.evidenceId}`;
  const previous = await prisma.reconciliationReview.findUnique({ where: { key } });
  if (!(next[previous?.status ?? "OPEN"] ?? []).includes(input.decision) ||
      (input.decision === "RESOLVED" && previous?.proposedBy === input.actor)) return false;
  const requiresEvidence = input.decision === "APPROVED" || input.decision === "RESOLVED";
  const evidence = requiresEvidence ? await checkProviderEvidence(input.kind, input.evidenceId) : null;
  if (requiresEvidence && (!evidence || (input.decision === "RESOLVED" && previous?.evidence !== evidence))) return false;
  return stockTransaction(async tx => {
    const exists = input.kind === "PAYMENT" ? await tx.paymentReconciliation.findUnique({ where: { paymentIntentId: input.evidenceId } }) :
      await tx.refundException.findUnique({ where: { key: input.evidenceId } });
    if (!exists || !await guard(tx) || !await staffAllowed(tx, input.actor, "reconciliation.write")) return false;
    const current = await tx.reconciliationReview.findUnique({ where: { key } });
    if (current?.status !== previous?.status || current?.updatedAt.getTime() !== previous?.updatedAt.getTime()) return false;
    const data = {
      status: input.decision, assigneeId: current?.assigneeId ?? input.actor,
      ...(input.decision === "APPROVED" ? { proposedBy: input.actor, evidence, reason: input.note } : {}),
      ...(input.decision === "RESOLVED" ? { resolvedBy: input.actor, resolvedAt: new Date() } : {}),
    };
    await tx.reconciliationReview.upsert({ where: { key }, update: data,
      create: { key, kind: input.kind, evidenceId: input.evidenceId, ...data } });
    await tx.reconciliationReviewEvent.create({ data: { reviewKey: key, actorId: input.actor,
      previous: current?.status ?? "OPEN", status: input.decision, note: input.note } });
    return true;
  }, true);
}

export function availableReviewDecisions(status: string) { return next[status] ?? []; }
