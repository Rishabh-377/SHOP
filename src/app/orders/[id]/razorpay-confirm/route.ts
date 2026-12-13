import { NextResponse } from "next/server";
import { z } from "zod";
import { accessibleRazorpayCheckout } from "@/lib/razorpay-access";
import { limitedBody, razorpayClient, razorpayConfig, razorpayOrderId, razorpayPaymentId, validRazorpaySignature } from "@/lib/razorpay";
import { reconcileRazorpayPayment, sameProvider } from "@/lib/razorpay-checkout";
import { takeLimit, trustedClient } from "@/lib/shared-rate-limit";

const headers = { "Cache-Control": "private, no-store" };
const callback = z.object({
  razorpay_order_id: razorpayOrderId, razorpay_payment_id: razorpayPaymentId,
  razorpay_signature: z.string().regex(/^[a-fA-F0-9]{64}$/),
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const config = razorpayConfig();
  if (!config || request.headers.get("origin") !== config.origin ||
      request.headers.get("content-type")?.split(";")[0] !== "application/json") return new NextResponse(null, { status: 404, headers });
  const requester = trustedClient(request.headers);
  if (!await takeLimit("razorpay-confirm", requester, requester === "shared" ? 120 : 12, 60)) {
    return new NextResponse(null, { status: 429, headers });
  }
  const entry = await accessibleRazorpayCheckout((await context.params).id);
  if (!entry?.providerOrderId || !sameProvider(config, entry)) return new NextResponse(null, { status: 404, headers });
  const input = callback.safeParse(await limitedBody(request, 2048).then(body => JSON.parse(body.toString("utf8"))).catch(() => null));
  if (!input.success || input.data.razorpay_order_id !== entry.providerOrderId ||
      !validRazorpaySignature(config.keySecret, entry.providerOrderId + "|" + input.data.razorpay_payment_id, input.data.razorpay_signature)) {
    return new NextResponse(null, { status: 400, headers });
  }
  try {
    const client = razorpayClient(config);
    const [order, payment] = await Promise.all([client.order(entry.providerOrderId), client.payment(input.data.razorpay_payment_id)]);
    if (order.id !== entry.providerOrderId || payment.id !== input.data.razorpay_payment_id) throw new Error("Provider association changed.");
    const status = await reconcileRazorpayPayment(config, order, payment);
    return NextResponse.json({ status }, { headers });
  } catch {
    return NextResponse.json({ status: "OPEN" }, { status: 503, headers });
  }
}
