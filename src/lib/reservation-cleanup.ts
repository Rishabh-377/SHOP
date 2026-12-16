import type { FreshGuard, StaffGuard } from "./staff-security";
import type { CheckoutAttempt } from "@/generated/prisma/client";
import type Stripe from "stripe";
import { resolveCheckoutIntent } from "./checkout-intent";
import { reconcilePaymentIntent } from "./payment-reconciliation";
import { prisma } from "./prisma";
import { stockTransaction } from "./stock-transaction";
import { stripe } from "./stripe";

const requestOptions = { timeout: 4000, maxNetworkRetries: 0 };
const leaseMs = 60_000;

function eligible(now: Date) {
  return {
    status: "OPEN",
    currency: "usd",
    reservationExpiresAt: { lte: now },
    OR: [{ cleanupAfter: null }, { cleanupAfter: { lte: now } }],
  };
}

async function linkVerifiedIntent(attempt: CheckoutAttempt, intent: Stripe.PaymentIntent, guard?: FreshGuard) {
  if (intent.metadata.checkoutAttemptId !== attempt.id ||
      (attempt.paymentIntentId && attempt.paymentIntentId !== intent.id)) {
    throw new Error("PaymentIntent association does not match");
  }
  await stockTransaction(async tx => {
    if (guard && !await guard(tx)) throw new Error("Fresh authentication required");
    const linked = await tx.checkoutAttempt.updateMany({
      where: { id: attempt.id, status: "OPEN", OR: [{ paymentIntentId: null }, { paymentIntentId: intent.id }] },
      data: { paymentIntentId: intent.id },
    });
    if (!linked.count) {
      const current = await tx.checkoutAttempt.findUnique({ where: { id: attempt.id } });
      if (current?.paymentIntentId !== intent.id) throw new Error("PaymentIntent association changed");
    }
  });
}

async function reconcileTerminal(intent: Stripe.PaymentIntent) {
  if (intent.status !== "succeeded" && intent.status !== "canceled") return false;
  await reconcilePaymentIntent(intent,
    intent.status === "succeeded" ? "payment_intent.succeeded" : "payment_intent.canceled",
    `stripe-api:${intent.id}:${intent.status}`, Math.floor(Date.now() / 1000));
  return true;
}

export async function cleanExpiredReservations(guard?: StaffGuard) {
  const candidates = await prisma.checkoutAttempt.findMany({
    where: eligible(new Date()), orderBy: [{ reservationExpiresAt: "asc" }, { id: "asc" }], take: 3,
  });
  const results: Array<{ id: string; outcome: string }> = [];
  for (const candidate of candidates) {
    const now = new Date();
    const leaseUntil = new Date(now.getTime() + leaseMs);
    const attempt = await stockTransaction(async (tx) => {
      if (guard && !await guard(tx)) throw new Error("Staff session unavailable");
      const claim = await tx.checkoutAttempt.updateMany({
        where: { id: candidate.id, ...eligible(now) }, data: { cleanupAfter: leaseUntil },
      });
      if (!claim.count) return null;
      await tx.stockReservation.updateMany({
        where: { attemptId: candidate.id, status: "ACTIVE" }, data: { status: "CANCELLATION_PENDING" },
      });
      return tx.checkoutAttempt.findUniqueOrThrow({ where: { id: candidate.id } });
    });
    if (!attempt) continue;

    let outcome = "RETRY_STRIPE";
    try {
      if (!attempt.paymentIntentId && Date.now() - attempt.createdAt.getTime() > 23 * 60 * 60 * 1000) {
        outcome = "ATTACH_VERIFIED_INTENT";
      } else {
        let intent = await resolveCheckoutIntent(attempt, true);
        if (intent.metadata.checkoutAttemptId !== attempt.id ||
            (attempt.paymentIntentId && attempt.paymentIntentId !== intent.id)) {
          outcome = "INTENT_ASSOCIATION_MISMATCH";
        } else {
          await linkVerifiedIntent(attempt, intent);
          if (intent.status === "processing") {
            outcome = "PAYMENT_PROCESSING";
          } else {
            if (intent.status !== "canceled" && intent.status !== "succeeded") {
              const expectedIntentId = intent.id;
              intent = await stripe.paymentIntents.cancel(expectedIntentId, {}, {
                ...requestOptions, idempotencyKey: `shop-cancel-${attempt.id}`,
              });
              if (intent.id !== expectedIntentId) throw new Error("Unexpected cancellation result");
            }
            if (intent.metadata.checkoutAttemptId !== attempt.id ||
                (attempt.paymentIntentId && attempt.paymentIntentId !== intent.id)) {
              throw new Error("Unexpected cancellation result");
            }
            outcome = await reconcileTerminal(intent) ? "TERMINAL" : "AWAITING_TERMINAL_STATE";
          }
        }
      }
    } catch {
      // The result may be uncertain after a network failure. Preserve the hold and retry.
    }
    await prisma.checkoutAttempt.updateMany({
      where: { id: attempt.id, status: "OPEN", cleanupAfter: leaseUntil },
      data: {
        cleanupError: outcome,
        cleanupAfter: new Date(Date.now() + (outcome === "ATTACH_VERIFIED_INTENT" ? 60 * leaseMs : leaseMs)),
      },
    });
    results.push({ id: attempt.id, outcome });
  }
  return results;
}

export async function attachExpiredCheckoutIntent(attemptId: string, paymentIntentId: string, guard: FreshGuard) {
  const attempt = await prisma.checkoutAttempt.findFirst({
    where: { id: attemptId, status: "OPEN", reservationExpiresAt: { lte: new Date() } },
  });
  if (!attempt) throw new Error("Expired checkout not found");
  const intent = await stripe.paymentIntents.retrieve(paymentIntentId, {}, requestOptions);
  if (intent.id !== paymentIntentId || intent.amount !== attempt.totalAmount || intent.currency !== attempt.currency) {
    throw new Error("Stripe payment details do not match checkout");
  }
  await linkVerifiedIntent(attempt, intent, guard);
  await reconcileTerminal(intent);
  await prisma.checkoutAttempt.updateMany({
    where: { id: attempt.id, status: "OPEN", paymentIntentId },
    data: { cleanupAfter: null, cleanupError: null },
  });
}
