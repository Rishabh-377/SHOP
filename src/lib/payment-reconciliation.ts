import { catalogPriceLimit } from "./money";
import type { CheckoutAttempt, Prisma } from "@/generated/prisma/client";
import type Stripe from "stripe";
import { z } from "zod";
import { stockTransaction } from "./stock-transaction";
import { logger } from "./logger";

import { captureStock, releaseStock, StockUnavailable } from "./stock-reservations";

const usdSnapshot = z.object({
  currency: z.literal("usd").optional(),
  total: z.number().int().positive().optional(),
  subtotal: z.number().int().nonnegative(), discount: z.number().int().nonnegative(),
  shipping: z.number().int().nonnegative(), tax: z.number().int().nonnegative(),
  lines: z.array(z.object({ productId: z.string().min(1), quantity: z.number().int().min(1).max(99),
    priceInCents: z.number().int().min(1).max(catalogPriceLimit.usd) })).min(1).max(100),
});

function storedUsdSnapshot(value: string) {
  try { return usdSnapshot.safeParse(JSON.parse(value)).data; } catch { return undefined; }
}

async function recordException(
  tx: Prisma.TransactionClient, eventId: string, intent: Stripe.PaymentIntent,
  reason: string, attempt?: CheckoutAttempt | null,
) {
  await tx.paymentReconciliation.upsert({
    where: { paymentIntentId: intent.id },
    update: {},
    create: {
      paymentIntentId: intent.id, attemptId: attempt?.id, eventId, reason,
      receivedAmount: intent.amount_received, expectedAmount: attempt?.totalAmount, currency: intent.currency,
    },
  });
  if (attempt) await tx.checkoutAttempt.updateMany({
    where: { id: attempt.id, status: { in: ["OPEN", "CANCELLED"] } },
    data: { status: "RECONCILE" },
  });
  return reason;
}

export async function processPaymentEvent(event: Stripe.Event) {
  if (event.type !== "payment_intent.succeeded" && event.type !== "payment_intent.canceled" &&
      event.type !== "payment_intent.payment_failed") return;
  return reconcilePaymentIntent(event.data.object as Stripe.PaymentIntent, event.type, event.id, event.created);
}

export async function reconcilePaymentIntent(intent: Stripe.PaymentIntent, type: string, eventId: string, created: number) {
  const success = type === "payment_intent.succeeded" && intent.status === "succeeded";
  const canceled = type === "payment_intent.canceled" && intent.status === "canceled";
  const failed = type === "payment_intent.payment_failed" && intent.status === "requires_payment_method";
  if (!success && !canceled && !failed) return;

  let exceptionReason;
  try {
    exceptionReason = await stockTransaction(async (tx) => {
      const attempt = await tx.checkoutAttempt.findUnique({ where: { paymentIntentId: intent.id } });
      if (!attempt) {
        const reference = intent.metadata?.checkoutAttemptId;
        const unlinked = reference ? await tx.checkoutAttempt.findUnique({ where: { id: reference } }) : null;
        if (unlinked?.currency === "usd" && !unlinked.paymentIntentId) throw new Error("Payment association is pending");
        if (success && !(await tx.order.findUnique({ where: { paymentIntentId: intent.id }, select: { id: true } }))) {
          return recordException(tx, eventId, intent, "UNKNOWN_PAYMENT");
        }
        return;
      }
      if (attempt.currency !== "usd") {
        return success ? recordException(tx, eventId, intent, "PROVIDER_CURRENCY_MISMATCH") : undefined;
      }
      if (attempt.status === "PAID" || attempt.status === "RECONCILE") return;

      if (attempt.id !== intent.metadata?.checkoutAttemptId) {
        if (success) return recordException(tx, eventId, intent, "ASSOCIATION_MISMATCH", attempt);
        return;
      }
      if (failed) {
        const failedAt = new Date(created * 1000);
        await tx.checkoutAttempt.updateMany({
          where: { id: attempt.id, status: "OPEN", OR: [{ failedAt: null }, { failedAt: { lt: failedAt } }] },
          data: { failedAt },
        });
        return;
      }
      if (canceled) {
        if (intent.amount_received > 0) {
          return recordException(tx, eventId, intent, "CANCELLED_WITH_FUNDS", attempt);
        }
        const changed = await tx.checkoutAttempt.updateMany({
          where: { id: attempt.id, status: "OPEN" }, data: { status: "CANCELLED" },
        });
        if (changed.count) await releaseStock(tx, attempt.id);
        if (changed.count && attempt.couponId) await tx.coupon.updateMany({
          where: { id: attempt.couponId, currentUses: { gt: 0 } }, data: { currentUses: { decrement: 1 } },
        });
        return;
      }

      if (attempt.status !== "OPEN" || intent.amount !== attempt.totalAmount ||
          intent.amount_received !== attempt.totalAmount || intent.currency !== attempt.currency) {
        return recordException(tx, eventId, intent, attempt.status !== "OPEN" ? "PAYMENT_AFTER_CANCELLATION" :
          intent.currency !== attempt.currency ? "CURRENCY_MISMATCH" : "AMOUNT_MISMATCH", attempt);
      }

      const email = intent.receipt_email;
      const shipping = intent.shipping;
      if (!email || !shipping?.name || !shipping.address?.line1 || shipping.address.country !== "US") {
        return recordException(tx, eventId, intent, "MISSING_FULFILLMENT_DETAILS", attempt);
      }
      const snapshot = storedUsdSnapshot(attempt.snapshot);
      if (attempt.currency !== "usd" || !snapshot || snapshot.discount > snapshot.subtotal ||
          (snapshot.total !== undefined && snapshot.total !== attempt.totalAmount) ||
          snapshot.subtotal - snapshot.discount + snapshot.shipping + snapshot.tax !== attempt.totalAmount ||
          snapshot.lines.reduce((sum, line) => sum + line.priceInCents * line.quantity, 0) !== snapshot.subtotal) {
        return recordException(tx, eventId, intent, "SNAPSHOT_MISMATCH", attempt);
      }
      const claimed = await tx.checkoutAttempt.updateMany({
        where: { id: attempt.id, status: "OPEN" }, data: { status: "PAID" },
      });
      if (!claimed.count) return;

      await captureStock(tx, attempt, snapshot);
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
          currency: attempt.currency, financialSnapshot: attempt.snapshot,
          totalAmount: attempt.totalAmount, paymentIntentId: intent.id, paymentStatus: "PAID", couponId: coupon?.id,
          items: { create: snapshot.lines.map(({ productId, quantity, priceInCents }) => ({
            productId, quantity, priceAtPurchase: priceInCents,
          })) },
        },
      });
    });
  } catch (error) {
    if (!(error instanceof StockUnavailable)) throw error;
    exceptionReason = await stockTransaction(async (tx) => {
      const attempt = await tx.checkoutAttempt.findUnique({ where: { paymentIntentId: intent.id } });
      if (!attempt || !["OPEN", "CANCELLED"].includes(attempt.status)) return;
      const guarded = await tx.checkoutAttempt.updateMany({
        where: { id: attempt.id, status: attempt.status }, data: { status: "RECONCILE" },
      });
      if (guarded.count) {
        return recordException(tx, eventId, intent,
          attempt.status === "CANCELLED" ? "PAYMENT_AFTER_CANCELLATION" : "INSUFFICIENT_STOCK", attempt);
      }
    });
  }
  if (exceptionReason) {
    logger.warn("payment_reconciliation_required", { eventId, paymentIntentId: intent.id, reason: exceptionReason });
  }
}
