import type Stripe from "stripe";
import { logger } from "./logger";
import { prisma } from "./prisma";
import { claimRefundExecution, hasUnresolvedRefundException, markRefundException, paymentEvidence, reconcileRefund, verifiedCharge } from "./refunds";
import { stripe } from "./stripe";

const readOptions = { timeout: 7000, maxNetworkRetries: 0 };
const retryWindow = 20 * 60 * 60 * 1000;
const ref = (value: string | { id: string } | null) => typeof value === "string" ? value : value?.id;

export async function processRefundEvent(event: Stripe.Event) {
  if (event.type !== "refund.created" && event.type !== "refund.updated" && event.type !== "refund.failed") return false;
  const refund = await stripe.refunds.retrieve(event.data.object.id, {}, readOptions);
  let intentId = ref(refund.payment_intent);
  if (!intentId && ref(refund.charge)) {
    const charge = await stripe.charges.retrieve(ref(refund.charge)!, {}, readOptions);
    intentId = ref(charge.payment_intent);
  }
  const intent = intentId ? await stripe.paymentIntents.retrieve(intentId, { expand: ["latest_charge"] }, readOptions) : null;
  if (intent && intent.livemode !== event.livemode) throw new Error("Refund provider mode mismatch");
  await reconcileRefund(refund, intent, event.id);
  return true;
}

export function refundExecutionEnabled() {
  return process.env.SHOP_ENV !== "public-demo" && process.env.SHOP_PUBLIC_DEMO !== "1" &&
    process.env.SHOP_ENABLE_STRIPE_TEST_REFUNDS === "1" &&
    /^(?:sk|rk)_test_/.test(process.env.STRIPE_SECRET_KEY ?? "") &&
    process.env.SHOP_DISABLE_PAYMENTS !== "1" && process.env.SHOP_STAGING_FIXTURE !== "1";
}

export async function executeRefund(id: string, now = new Date()) {
  if (!refundExecutionEnabled()) return;
  const refund = await claimRefundExecution(id, now);
  if (!refund?.paymentIntentId || !refund.firstAttemptAt) return;
  try {
    const order = await prisma.order.findUniqueOrThrow({ where: { id: refund.orderId } });
    if (order.paymentIntentId !== refund.paymentIntentId || (await paymentEvidence(prisma, order))?.currency !== refund.currency) {
      return await markRefundException(refund, "EXECUTION_EVIDENCE_MISMATCH");
    }
    const intent = await stripe.paymentIntents.retrieve(refund.paymentIntentId, { expand: ["latest_charge"] }, readOptions);
    const charge = verifiedCharge(intent);
    if (!charge || intent.livemode || intent.id !== refund.paymentIntentId ||
        intent.amount_received !== order.totalAmount || intent.currency !== refund.currency) {
      return await markRefundException(refund, "EXECUTION_EVIDENCE_MISMATCH");
    }
    let current: Stripe.Refund | undefined;
    if (refund.providerRefundId) current = await stripe.refunds.retrieve(refund.providerRefundId, {}, readOptions);
    else {
      // Import provider-side activity before creating any new refund. A truncated list requires review.
      const existing = await stripe.refunds.list({ payment_intent: intent.id, limit: 100 }, readOptions);
      for (const entry of existing.data) {
        await reconcileRefund(entry, intent, "provider-list");
        if (entry.metadata?.shopRefundId === refund.id) current = entry;
      }
      if (current) return;
      if (existing.has_more || now.getTime() - refund.firstAttemptAt.getTime() >= retryWindow) {
        return await markRefundException(refund, "REFUND_RETRY_REQUIRES_REVIEW");
      }
      if (await hasUnresolvedRefundException(prisma, order.id)) return;
      current = await stripe.refunds.create({ charge: charge.id, amount: refund.amount, metadata: { shopRefundId: refund.id } },
        { ...readOptions, idempotencyKey: `shop-refund-${refund.id}` });
    }
    await reconcileRefund(current, intent, "provider-read");
  } catch {
    // Provider execution might have happened even if we did not receive a response.
    logger.warn("refund_provider_retry_pending");
  }
}
