import type { CheckoutAttempt } from "@/generated/prisma/client";
import { stripeUsdAmounts } from "./money";
import { stripe } from "./stripe";

export function resolveCheckoutIntent(attempt: CheckoutAttempt, cleanup = false) {
  const options = cleanup ? { timeout: 4000, maxNetworkRetries: 0 } : {};
  if (attempt.currency !== "usd") throw new Error("Stripe checkout intents are limited to USD.");
  if (attempt.paymentIntentId) return stripe.paymentIntents.retrieve(attempt.paymentIntentId, {}, options);
  if (attempt.totalAmount < stripeUsdAmounts.minimum || attempt.totalAmount > stripeUsdAmounts.maximum) {
    throw new Error("USD amount is outside the online provider range.");
  }
  // Stripe retains idempotency keys for at least 24 hours. Never replay outside that window.
  if (Date.now() - attempt.createdAt.getTime() > 23 * 60 * 60 * 1000) {
    throw new Error("Unlinked intent requires staff review");
  }
  return stripe.paymentIntents.create({
    amount: attempt.totalAmount, currency: attempt.currency,
    automatic_payment_methods: { enabled: true },
    metadata: { checkoutAttemptId: attempt.id },
  }, { ...options, idempotencyKey: `shop-checkout-${attempt.id}` });
}
