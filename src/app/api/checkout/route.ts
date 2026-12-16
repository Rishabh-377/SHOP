import { createHmac } from "node:crypto";
import { sessionSecret } from "@/lib/session-secret";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentCustomer } from "@/lib/auth";
import { checkoutCart, priceCheckout, PricingError, publicCheckoutQuote } from "@/lib/checkout-pricing";
import { grantGuestOrderAccess } from "@/lib/order-access";
import { prisma } from "@/lib/prisma";
import { resolveCheckoutIntent } from "@/lib/checkout-intent";
import { stockTransaction } from "@/lib/stock-transaction";
import { reservationExpiry, reserveStock } from "@/lib/stock-reservations";
import { takeLimit, trustedClient } from "@/lib/shared-rate-limit";

const inputSchema = checkoutCart.extend({
  attemptId: z.uuid(),
  quoteHash: z.string().regex(/^[a-f0-9]{64}$/),
});

export async function POST(request: Request) {
  if (process.env.SHOP_ENV === "razorpay-sandbox") {
    return NextResponse.json({ error: "USD checkout is unavailable in the Razorpay sandbox." }, { status: 503 });
  }
  if (process.env.SHOP_DISABLE_PAYMENTS === "1") {
    return NextResponse.json({ error: "Online payment is unavailable in this environment." }, { status: 503 });
  }
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return NextResponse.json({ error: "Expected a JSON request" }, { status: 415 });
  }
  const client = trustedClient(request.headers);
  if (!await takeLimit("checkout", client, client === "shared" ? 120 : 10, 60)) {
    return NextResponse.json({ error: "Too many checkout requests." }, { status: 429 });
  }
  const input = inputSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return NextResponse.json({ error: "Invalid checkout or missing reviewed quote." }, { status: 400 });

  try {
    const userId = (await getCurrentCustomer())?.userId ?? null;
    const { quoteHash } = input.data;
    const attemptId = createHmac("sha256", sessionSecret).update("shop-checkout:").update(input.data.attemptId).digest("hex");
    const prepared = await stockTransaction(async (tx) => {
      const existing = await tx.checkoutAttempt.findUnique({ where: { id: attemptId } });
      if (existing) {
        if (existing.userId !== userId || existing.quoteHash !== quoteHash) {
          throw new PricingError("Checkout attempt is unavailable.", 409);
        }
        if (existing.status === "CANCELLED") return { canceled: true };
        if (existing.status !== "OPEN") throw new PricingError("Checkout attempt is unavailable.", 409);
        if (existing.reservationExpiresAt && existing.reservationExpiresAt <= new Date()) {
          throw new PricingError("Your stock reservation expired. Check payment status before starting again.", 409);
        }
        return { attempt: existing };
      }

      const quote = await priceCheckout(tx, input.data);
      if (quote.quoteHash !== quoteHash) return { revised: publicCheckoutQuote(quote) };

      const { coupon, snapshot } = quote;
      if (snapshot.currency !== "usd") throw new PricingError("Online INR payments are unavailable.", 503);
      const expiresAt = reservationExpiry();
      const attempt = await tx.checkoutAttempt.create({ data: {
        id: attemptId, userId, couponId: snapshot.couponId, quoteHash,
        snapshot: JSON.stringify(snapshot), currency: snapshot.currency, totalAmount: snapshot.total,
        reservationExpiresAt: expiresAt,
      } });
      await reserveStock(tx, attempt.id, expiresAt, snapshot);
      if (coupon) {
        const reserved = await tx.coupon.updateMany({
          where: { id: coupon.id, currentUses: coupon.currentUses, isActive: true,
            OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
          data: { currentUses: { increment: 1 } },
        });
        if (reserved.count !== 1) throw new PricingError("Coupon availability changed. Review your cart.", 409);
      }
      return { attempt };
    }, true);

    if (prepared.canceled) {
      return NextResponse.json({ error: "Your previous checkout was cancelled. Review your cart to start again.", restartAllowed: true }, { status: 409 });
    }
    if (!prepared.attempt) {
      return NextResponse.json({ error: "Prices changed. Review the new total.", quote: prepared.revised }, { status: 409 });
    }
    const { attempt } = prepared;
    if (!attempt.paymentIntentId && Date.now() - attempt.createdAt.getTime() > 23 * 60 * 60 * 1000) {
      throw new PricingError("This checkout requires support review.", 409);
    }
    const intent = await resolveCheckoutIntent(attempt);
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
    if (attempt.reservationExpiresAt && attempt.reservationExpiresAt <= new Date()) {
      return NextResponse.json({ error: "Stock reservation expired. Check payment status.", paymentIntentId: intent.id },
        { status: 409, headers: { "Cache-Control": "private, no-store" } });
    }

    return NextResponse.json({ clientSecret: intent.client_secret, paymentIntentId: intent.id, totalAmount: attempt.totalAmount, reservationExpiresAt: attempt.reservationExpiresAt },
      { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof PricingError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: "Checkout could not be started. Retry this attempt." }, { status: 503 });
  }
}
