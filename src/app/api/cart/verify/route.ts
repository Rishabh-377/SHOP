import { NextResponse } from "next/server";
import { checkoutCart, priceCheckout, PricingError, publicCheckoutQuote } from "@/lib/checkout-pricing";
import { prisma } from "@/lib/prisma";
import { stockTransaction } from "@/lib/stock-transaction";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const input = checkoutCart.safeParse(Array.isArray(body) ? { items: body } : body);
  if (!input.success) return NextResponse.json({ error: "Invalid cart or coupon." }, { status: 400 });
  try {
    return NextResponse.json(publicCheckoutQuote(await (input.data.destination ? stockTransaction(tx => priceCheckout(tx, input.data)) : priceCheckout(prisma, input.data))), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof PricingError ? error.message : "Could not price this cart." },
      { status: error instanceof PricingError ? error.status : 500 });
  }
}
