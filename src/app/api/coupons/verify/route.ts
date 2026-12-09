import { NextResponse } from "next/server";
import { z } from "zod";
import { checkoutCart, priceCheckout, PricingError } from "@/lib/checkout-pricing";
import { takeLimit, trustedClient } from "@/lib/shared-rate-limit";
import { prisma } from "@/lib/prisma";

const inputSchema = checkoutCart.extend({ code: z.string().trim().min(1).max(64) });
export async function POST(request: Request) {
  const client = trustedClient(request.headers);
  if (!await takeLimit("coupon", client, client === "shared" ? 120 : 20, 60)) {
    return NextResponse.json({ error: "Too many coupon requests." }, { status: 429 });
  }
  const input = inputSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return NextResponse.json({ error: "Invalid cart or coupon." }, { status: 400 });
  try {
    const quote = await priceCheckout(prisma, { items: input.data.items, couponCode: input.data.code });
    return NextResponse.json({
      valid: true, code: quote.coupon?.code, discountAmountInCents: quote.snapshot.discount,
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof PricingError ? error.message : "Could not verify coupon." },
      { status: error instanceof PricingError ? error.status : 500 });
  }
}
