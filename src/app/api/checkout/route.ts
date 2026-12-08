import { createHmac } from "node:crypto";
import { sessionSecret } from "@/lib/session-secret";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentCustomer } from "@/lib/auth";
import { checkoutCart, priceCheckout, PricingError, publicCheckoutQuote } from "@/lib/checkout-pricing";
import { grantGuestOrderAccess } from "@/lib/order-access";
import { prisma } from "@/lib/prisma";
import { stripe } from "@/lib/stripe";
import { checkRateLimit } from "@/lib/rateLimit";

const inputSchema = checkoutCart.extend({
  attemptId: z.uuid(),
  quoteHash: z.string().regex(/^[a-f0-9]{64}$/),
});

export async function POST(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return NextResponse.json({ error: "Expected a JSON request" }, { status: 415 });
  }
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0] ?? "unknown";
  if (!checkRateLimit(`checkout_${ip}`, { limit: 10 }).success) {
    return NextResponse.json({ error: "Too many checkout requests." }, { status: 429 });
  }
  const input = inputSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return NextResponse.json({ error: "Invalid checkout or missing reviewed quote." }, { status: 400 });

  try {
    const userId = (await getCurrentCustomer())?.userId ?? null;
    const { quoteHash } = input.data;
    const attemptId = createHmac("sha256", sessionSecret).update("shop-checkout:").update(input.data.attemptId).digest("hex");
    const prepared = await prisma.$transaction(async (tx) => {
      const existing = await tx.checkoutAttempt.findUnique({ where: { id: attemptId } });
      if (existing) {
        if (existing.userId !== userId || existing.quoteHash !== quoteHash || existing.status !== "OPEN") {
          throw new PricingError("Checkout attempt is unavailable.", 409);
        }
        return { attempt: existing };
      }

      const quote = await priceCheckout(tx, input.data);
      if (quote.quoteHash !== quoteHash) return { revised: publicCheckoutQuote(quote) };

      const { coupon, snapshot } = quote;
      if (coupon) {
        const reserved = await tx.coupon.updateMany({
          where: { id: coupon.id, currentUses: coupon.currentUses, isActive: true,
            OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
          data: { currentUses: { increment: 1 } },
        });
        if (reserved.count !== 1) throw new PricingError("Coupon availability changed. Review your cart.", 409);
      }
      return { attempt: await tx.checkoutAttempt.create({ data: {
        id: attemptId, userId, couponId: snapshot.couponId, quoteHash,
        snapshot: JSON.stringify(snapshot), currency: snapshot.currency, totalAmount: snapshot.total,
      } }) };
    }, { isolationLevel: "Serializable" });

    if (!prepared.attempt) {
      return NextResponse.json({ error: "Prices changed. Review the new total.", quote: prepared.revised }, { status: 409 });
    }
    const { attempt } = prepared;
    // Stripe retains idempotency keys for at least 24 hours. Never create a replacement after that window.
    if (!attempt.paymentIntentId && Date.now() - attempt.createdAt.getTime() > 23 * 60 * 60 * 1000) {
      throw new PricingError("This checkout requires support review.", 409);
    }
    const intent = attempt.paymentIntentId
      ? await stripe.paymentIntents.retrieve(attempt.paymentIntentId)
      : await stripe.paymentIntents.create({
        amount: attempt.totalAmount, currency: attempt.currency,
        automatic_payment_methods: { enabled: true },
        metadata: { checkoutAttemptId: attempt.id },
      }, { idempotencyKey: `shop-checkout-${attempt.id}` });
    const linked = await prisma.checkoutAttempt.updateMany({
      where: { id: attempt.id, status: "OPEN", OR: [{ paymentIntentId: null }, { paymentIntentId: intent.id }] },
      data: { paymentIntentId: intent.id },
    });
    if (linked.count !== 1) throw new PricingError("Checkout state changed. Check order status.", 409);
    if (!intent.client_secret || intent.amount !== attempt.totalAmount || intent.currency !== attempt.currency ||
        intent.metadata.checkoutAttemptId !== attempt.id) {
      throw new PricingError("Payment setup requires support review.", 409);
    }
    if (!userId) await grantGuestOrderAccess(intent.id);

    return NextResponse.json({ clientSecret: intent.client_secret, paymentIntentId: intent.id, totalAmount: attempt.totalAmount },
      { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof PricingError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: "Checkout could not be started. Retry this attempt." }, { status: 503 });
  }
}
