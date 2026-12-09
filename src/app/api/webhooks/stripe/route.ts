import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { processPaymentEvent } from "@/lib/payment-reconciliation";
import { processRefundEvent } from "@/lib/stripe-refunds";
import { stripe } from "@/lib/stripe";

export async function POST(request: Request) {
  if (process.env.SHOP_DISABLE_PAYMENTS === "1") {
    return NextResponse.json({ error: "Online payment is unavailable in this environment." }, { status: 503 });
  }
  const signature = request.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "Missing signature" }, { status: 400 });

  let event;
  try {
    event = stripe.webhooks.constructEvent(await request.text(), signature, env.STRIPE_WEBHOOK_SECRET);
  } catch {
    return NextResponse.json({ error: "Invalid webhook signature" }, { status: 400 });
  }
  if (event.livemode !== /^(?:sk|rk)_live_/.test(env.STRIPE_SECRET_KEY)) {
    return NextResponse.json({ error: "Unexpected webhook mode" }, { status: 400 });
  }

  try {
    if (!(await processRefundEvent(event))) await processPaymentEvent(event);
    return NextResponse.json({ received: true });
  } catch {
    logger.error("stripe_webhook_retry", { eventId: event.id, eventType: event.type });
    return NextResponse.json({ error: "Webhook processing will need retry" }, { status: 503 });
  }
}
