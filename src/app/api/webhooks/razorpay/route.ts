import { NextResponse } from "next/server";
import { limitedBody, razorpayConfig, validRazorpaySignature } from "@/lib/razorpay";
import { storeRazorpayWebhook } from "@/lib/razorpay-webhooks";

export async function POST(request: Request) {
  const config = razorpayConfig();
  const headers = { "Cache-Control": "no-store" };
  if (!config) return new NextResponse(null, { status: 404, headers });
  const bytes = await limitedBody(request, 65_536).catch(() => null);
  if (!bytes || !validRazorpaySignature(config.webhookSecret, bytes, request.headers.get("x-razorpay-signature"))) {
    return new NextResponse(null, { status: 400, headers });
  }
  try {
    const status = await storeRazorpayWebhook(bytes, request.headers.get("x-razorpay-event-id") ?? "", config);
    return new NextResponse(null, { status, headers });
  } catch {
    return new NextResponse(null, { status: 503, headers });
  }
}
