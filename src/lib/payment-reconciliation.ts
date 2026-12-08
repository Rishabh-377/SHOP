import type { CheckoutAttempt, Prisma } from "@prisma/client";
import type Stripe from "stripe";
import type { CheckoutSnapshot } from "./checkout-pricing";
import { prisma } from "./prisma";

class StockUnavailable extends Error {}

async function recordException(
  tx: Prisma.TransactionClient, event: Stripe.Event, intent: Stripe.PaymentIntent,
  reason: string, attempt?: CheckoutAttempt | null,
) {
  await tx.paymentReconciliation.upsert({
    where: { paymentIntentId: intent.id },
    update: {},
    create: {
      paymentIntentId: intent.id, attemptId: attempt?.id, eventId: event.id, reason,
      receivedAmount: intent.amount_received, expectedAmount: attempt?.totalAmount, currency: intent.currency,
    },
  });
  if (attempt) await tx.checkoutAttempt.updateMany({
    where: { id: attempt.id, status: { in: ["OPEN", "CANCELLED"] } },
    data: { status: "RECONCILE" },
  });
}

export async function processPaymentEvent(event: Stripe.Event) {
  if (event.type !== "payment_intent.succeeded" && event.type !== "payment_intent.canceled" &&
      event.type !== "payment_intent.payment_failed") return;
  const intent = event.data.object as Stripe.PaymentIntent;
  const success = event.type === "payment_intent.succeeded" && intent.status === "succeeded";
  const canceled = event.type === "payment_intent.canceled" && intent.status === "canceled";
  const failed = event.type === "payment_intent.payment_failed" && intent.status === "requires_payment_method";
  if (!success && !canceled && !failed) return;

  try {
    await prisma.$transaction(async (tx) => {
      const attempt = await tx.checkoutAttempt.findUnique({ where: { paymentIntentId: intent.id } });
      if (!attempt) {
        const reference = intent.metadata?.checkoutAttemptId;
        const unlinked = reference && await tx.checkoutAttempt.findUnique({ where: { id: reference } });
        if (unlinked && !unlinked.paymentIntentId) throw new Error("Payment association is pending");
        if (success && !(await tx.order.findUnique({ where: { paymentIntentId: intent.id }, select: { id: true } }))) {
          await recordException(tx, event, intent, "UNKNOWN_PAYMENT");
        }
        return;
      }
      if (attempt.status === "PAID" || attempt.status === "RECONCILE") return;

      if (attempt.id !== intent.metadata?.checkoutAttemptId) {
        if (success) await recordException(tx, event, intent, "ASSOCIATION_MISMATCH", attempt);
        return;
      }
      if (failed) {
        const failedAt = new Date(event.created * 1000);
        await tx.checkoutAttempt.updateMany({
          where: { id: attempt.id, status: "OPEN", OR: [{ failedAt: null }, { failedAt: { lt: failedAt } }] },
          data: { failedAt },
        });
        return;
      }
      if (canceled) {
        const changed = await tx.checkoutAttempt.updateMany({
          where: { id: attempt.id, status: "OPEN" }, data: { status: "CANCELLED" },
        });
        if (changed.count && attempt.couponId) await tx.coupon.updateMany({
          where: { id: attempt.couponId, currentUses: { gt: 0 } }, data: { currentUses: { decrement: 1 } },
        });
        return;
      }

      if (attempt.status !== "OPEN" || intent.amount !== attempt.totalAmount ||
          intent.amount_received !== attempt.totalAmount || intent.currency !== attempt.currency) {
        await recordException(tx, event, intent, attempt.status !== "OPEN" ? "PAYMENT_AFTER_CANCELLATION" :
          intent.currency !== attempt.currency ? "CURRENCY_MISMATCH" : "AMOUNT_MISMATCH", attempt);
        return;
      }

      const email = intent.receipt_email;
      const shipping = intent.shipping;
      if (!email || !shipping?.name || !shipping.address?.line1 || shipping.address.country !== "US") {
        await recordException(tx, event, intent, "MISSING_FULFILLMENT_DETAILS", attempt);
        return;
      }
      const snapshot = JSON.parse(attempt.snapshot) as CheckoutSnapshot;
      const claimed = await tx.checkoutAttempt.updateMany({
        where: { id: attempt.id, status: "OPEN" }, data: { status: "PAID" },
      });
      if (!claimed.count) return;

      for (const line of snapshot.lines) {
        const stock = await tx.product.updateMany({
          where: { id: line.productId, isActive: true, inventoryCount: { gte: line.quantity } },
          data: { inventoryCount: { decrement: line.quantity } },
        });
        if (!stock.count) throw new StockUnavailable();
      }
      const owner = attempt.userId ? await tx.user.findFirst({
        where: { id: attempt.userId, role: "CUSTOMER" }, select: { id: true },
      }) : null;
      const coupon = attempt.couponId ? await tx.coupon.findUnique({
        where: { id: attempt.couponId }, select: { id: true },
      }) : null;
      await tx.order.create({
        data: {
          userId: owner?.id, customerEmail: email, customerName: shipping.name,
          shippingAddress: shipping.address.line1, shippingCity: shipping.address.city,
          shippingState: shipping.address.state, shippingPostal: shipping.address.postal_code,
          shippingCountry: shipping.address.country,
          subtotalAmount: snapshot.subtotal, discountAmount: snapshot.discount, shippingAmount: snapshot.shipping,
          totalAmount: attempt.totalAmount, paymentIntentId: intent.id, paymentStatus: "PAID", couponId: coupon?.id,
          items: { create: snapshot.lines.map(({ productId, quantity, priceInCents }) => ({
            productId, quantity, priceAtPurchase: priceInCents,
          })) },
        },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (!(error instanceof StockUnavailable)) throw error;
    await prisma.$transaction(async (tx) => {
      const attempt = await tx.checkoutAttempt.findUnique({ where: { paymentIntentId: intent.id } });
      if (!attempt || !["OPEN", "CANCELLED"].includes(attempt.status)) return;
      const guarded = await tx.checkoutAttempt.updateMany({
        where: { id: attempt.id, status: attempt.status }, data: { status: "RECONCILE" },
      });
      if (guarded.count) {
        await recordException(tx, event, intent,
          attempt.status === "CANCELLED" ? "PAYMENT_AFTER_CANCELLATION" : "INSUFFICIENT_STOCK", attempt);
      }
    }, { isolationLevel: "Serializable" });
  }
}
