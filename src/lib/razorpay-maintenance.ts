import { prisma } from "./prisma";
import { type RazorpayClient, type RazorpayConfig } from "./razorpay";
import { providerIssue, reconcileRazorpayPayment } from "./razorpay-checkout";
import { releaseStock } from "./stock-reservations";
import { stockTransaction } from "./stock-transaction";

const maxAttempts = 8;
const scope = (config: RazorpayConfig) => ({ account: config.account, environment: config.environment });

export async function expireRazorpayReservations(config: RazorpayConfig, now: Date) {
  const candidates = await prisma.providerCheckout.findMany({
    where: { ...scope(config), provider: "RAZORPAY", attempt: { status: "OPEN", reservationExpiresAt: { lte: now } } },
    select: { attemptId: true }, take: 12, orderBy: { updatedAt: "asc" },
  });
  let expired = 0;
  for (const { attemptId } of candidates) {
    expired += await stockTransaction(async tx => {
      const claim = await tx.checkoutAttempt.updateMany({
        where: { id: attemptId, status: "OPEN", reservationExpiresAt: { lte: now } }, data: { status: "RECONCILE" },
      });
      if (!claim.count) return 0;
      await releaseStock(tx, attemptId, "RAZORPAY_LOCAL_EXPIRY");
      const attempt = await tx.checkoutAttempt.findUniqueOrThrow({ where: { id: attemptId }, select: { couponId: true } });
      if (attempt.couponId) await tx.coupon.updateMany({
        where: { id: attempt.couponId, currentUses: { gt: 0 } }, data: { currentUses: { decrement: 1 } },
      });
      const pending = await tx.providerCheckout.findUniqueOrThrow({ where: { attemptId }, select: { state: true, providerOrderId: true } });
      if (pending.state === "CREATING" && !pending.providerOrderId) {
        await providerIssue(tx, config, "ORDER_CREATION_UNCONFIRMED", attemptId, { attemptId });
      }
      await tx.providerCheckout.update({ where: { attemptId }, data: { state: "EXPIRED" } });
      await tx.auditLog.create({ data: { action: "RAZORPAY_TEST_HOLD_EXPIRED", targetId: attemptId } });
      return 1;
    }, true);
  }
  return expired;
}

async function reconcileOrder(config: RazorpayConfig, client: RazorpayClient, orderId: string, paymentId?: string) {
  const [order, result] = await Promise.all([client.order(orderId),
    paymentId ? client.payment(paymentId).then(item => ({ items: [item] })) : client.payments(orderId)]);
  if (order.id !== orderId || result.items.some(item => item.order_id !== orderId || (paymentId && item.id !== paymentId))) {
    throw new Error("Provider response did not match the queued identifier.");
  }
  for (const item of result.items) await reconcileRazorpayPayment(config, order, item);
}

export async function runRazorpayMaintenance(config: RazorpayConfig, client: RazorpayClient, now: Date,
  reconcileRefund: (id: string) => Promise<void>) {
  const due = { ...scope(config), processedAt: null, attempts: { lt: maxAttempts },
    OR: [{ retryAt: null }, { retryAt: { lte: now } }] };
  const events = await prisma.providerWebhookEvent.findMany({ where: due, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 5 });
  for (const event of events) {
    const lease = new Date(now.getTime() + 120_000);
    const claimed = await prisma.providerWebhookEvent.updateMany({
      where: { ...due, id: event.id, attempts: event.attempts },
      data: { attempts: { increment: 1 }, retryAt: lease },
    });
    if (!claimed.count) continue;
    const owned = { id: event.id, retryAt: lease, processedAt: null };
    try {
      if (event.kind.startsWith("refund.")) await reconcileRefund(event.reference);
      else if (event.providerOrderId) await reconcileOrder(config, client, event.providerOrderId, event.kind.startsWith("payment.") ? event.reference : undefined);
      else throw new Error("Missing provider order evidence.");
      await prisma.providerWebhookEvent.updateMany({ where: owned, data: { retryAt: null, processedAt: new Date() } });
    } catch {
      const attempts = event.attempts + 1;
      if (attempts === maxAttempts) await providerIssue(prisma, config, "WEBHOOK_RETRIES_EXHAUSTED", event.id,
        { providerOrderId: event.providerOrderId ?? undefined });
      await prisma.providerWebhookEvent.updateMany({ where: owned, data: { retryAt: new Date(now.getTime() + attempts * 120_000) } });
    }
  }
  // Recover a captured payment after a closed browser, even without a public webhook.
  // Rotating updatedAt keeps an old or unavailable provider order from blocking the rest.
  const recent = await prisma.providerCheckout.findMany({ where: { ...scope(config), provider: "RAZORPAY",
    providerOrderId: { not: null }, state: { in: ["CREATING", "LINKED", "EXPIRED"] },
    updatedAt: { lte: new Date(now.getTime() - 15_000) }, createdAt: { gte: new Date(now.getTime() - 86_400_000) },
  }, select: { attemptId: true, providerOrderId: true, updatedAt: true }, orderBy: { updatedAt: "asc" }, take: 3 });
  for (const entry of recent) {
    if (!entry.providerOrderId) continue;
    const claim = await prisma.providerCheckout.updateMany({
      where: { attemptId: entry.attemptId, updatedAt: entry.updatedAt }, data: { updatedAt: now },
    });
    if (claim.count) await reconcileOrder(config, client, entry.providerOrderId).catch(() => undefined);
  }
  return expireRazorpayReservations(config, now);
}
