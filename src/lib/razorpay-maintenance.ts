import { prisma } from "./prisma";
import { type RazorpayClient, type RazorpayConfig } from "./razorpay";
import { providerIssue, reconcileRazorpayPayment } from "./razorpay-checkout";
import { releaseStock } from "./stock-reservations";
import { stockTransaction } from "./stock-transaction";

const maxAttempts = 8;
const scope = (config: RazorpayConfig) => ({ account: config.account, environment: config.environment });

export async function expireRazorpayReservations(config: RazorpayConfig, now: Date) {
  if (process.env.SHOP_ENV === "public-demo" || process.env.SHOP_PUBLIC_DEMO === "1") throw new Error("Commerce operations are disabled.");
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

export async function reconcileOrder(config: RazorpayConfig, client: RazorpayClient, orderId: string, paymentId?: string) {
  if (process.env.SHOP_ENV === "public-demo" || process.env.SHOP_PUBLIC_DEMO === "1") throw new Error("Commerce operations are disabled.");
  const [order, result] = await Promise.all([client.order(orderId),
    paymentId ? client.payment(paymentId).then(item => ({ items: [item] })) : client.payments(orderId)]);
  if (order.id !== orderId || result.items.some(item => item.order_id !== orderId || (paymentId && item.id !== paymentId))) {
    throw new Error("Provider response did not match the queued identifier.");
  }
  let captured = false;
  for (const item of result.items) {
    const outcome = await reconcileRazorpayPayment(config, order, item);
    if (item.captured && (outcome === "PAID" || outcome === "RECONCILE")) captured = true;
  }
  return captured;
}

export async function runRazorpayMaintenance(config: RazorpayConfig, client: RazorpayClient, now: Date,
  reconcileRefund: (id: string) => Promise<void>) {
  if (process.env.SHOP_ENV === "public-demo" || process.env.SHOP_PUBLIC_DEMO === "1") throw new Error("Commerce operations are disabled.");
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
  const abandoned = await prisma.providerWebhookEvent.findMany({ where: {
    ...scope(config), processedAt: null, attempts: maxAttempts, retryAt: { lte: now },
  }, select: { id: true, providerOrderId: true, retryAt: true }, take: 5, orderBy: { retryAt: "asc" } });
  for (const event of abandoned) {
    await stockTransaction(async tx => {
      const claim = await tx.providerWebhookEvent.updateMany({
        where: { id: event.id, processedAt: null, retryAt: event.retryAt }, data: { retryAt: null },
      });
      if (claim.count) await providerIssue(tx, config, "WEBHOOK_RETRIES_EXHAUSTED", event.id,
        { providerOrderId: event.providerOrderId ?? undefined });
    }, true);
  }
  await pollRazorpayCheckouts(config, client, now);
  return expireRazorpayReservations(config, now);
}

const minute = 60_000;
const day = 24 * 60 * minute;

export async function pollRazorpayCheckouts(config: RazorpayConfig, client: RazorpayClient, now: Date) {
  if (process.env.SHOP_ENV === "public-demo" || process.env.SHOP_PUBLIC_DEMO === "1") throw new Error("Commerce operations are disabled.");
  const due = { ...scope(config), provider: "RAZORPAY", providerOrderId: { not: null },
    state: { in: ["CREATING", "LINKED", "EXPIRED"] }, pollStoppedAt: null,
    AND: [
      { OR: [{ pollNextAt: null }, { pollNextAt: { lte: now } }] },
      { OR: [{ pollLeaseUntil: null }, { pollLeaseUntil: { lte: now } }] },
    ],
  };
  const candidates = await prisma.providerCheckout.findMany({
    where: due, select: { attemptId: true, providerOrderId: true, createdAt: true, pollFailures: true },
    orderBy: [{ pollLastAt: { sort: "asc", nulls: "first" } }, { attemptId: "asc" }], take: 3,
  });
  for (const entry of candidates) {
    if (!entry.providerOrderId) continue;
    const orderId = entry.providerOrderId;
    const lease = new Date(now.getTime() + 2 * minute);
    const claim = await prisma.providerCheckout.updateMany({
      where: { ...due, attemptId: entry.attemptId }, data: { pollLeaseUntil: lease },
    });
    if (!claim.count) continue;
    let failed = false;
    let captureObserved = false;
    try {
      captureObserved = await reconcileOrder(config, client, orderId);
    } catch {
      failed = true;
    }
    const failures = failed ? entry.pollFailures + 1 : 0;
    const age = now.getTime() - entry.createdAt.getTime();
    const escalate = failures >= maxAttempts || (age >= 7 * day && !captureObserved);
    const stop = captureObserved || escalate;
    const nextDelay = failed ? Math.min(6 * 60 * minute, minute * 2 ** Math.min(failures, maxAttempts)) :
      age >= day ? 6 * 60 * minute : age >= 60 * minute ? 15 * minute : 30_000;
    await stockTransaction(async tx => {
      const finished = await tx.providerCheckout.updateMany({
        where: { attemptId: entry.attemptId, pollLeaseUntil: lease },
        data: { pollLeaseUntil: null, pollLastAt: now, pollNextAt: stop ? null : new Date(now.getTime() + nextDelay),
          pollStoppedAt: stop ? now : null, pollFailures: failures, pollLastError: failed ? "PROVIDER_VERIFICATION_UNAVAILABLE" : null },
      });
      if (finished.count && escalate) await providerIssue(tx, config, "PAYMENT_POLLING_REVIEW_REQUIRED", entry.attemptId,
        { attemptId: entry.attemptId, providerOrderId: orderId });
    }, true);
  }
}
