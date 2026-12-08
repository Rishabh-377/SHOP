import { NextResponse } from "next/server";
import { checkoutCart, priceCheckout, PricingError, publicCheckoutQuote } from "@/lib/checkout-pricing";
import { prisma } from "@/lib/prisma";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const input = checkoutCart.safeParse(Array.isArray(body) ? { items: body } : body);
  if (!input.success) return NextResponse.json({ error: "Invalid cart or coupon." }, { status: 400 });
  try {
    return NextResponse.json(publicCheckoutQuote(await priceCheckout(prisma, input.data)), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof PricingError ? error.message : "Could not price this cart." },
      { status: error instanceof PricingError ? error.status : 500 });
  }
}
