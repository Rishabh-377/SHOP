import { NextResponse } from "next/server";
import { getCurrentCustomer } from "@/lib/auth";
import { PricingError } from "@/lib/checkout-pricing";
import { grantGuestOrderAccess } from "@/lib/order-access";
import { limitedBody, razorpayClient, razorpayConfig } from "@/lib/razorpay";
import { prepareRazorpay, razorpayInput } from "@/lib/razorpay-checkout";
import { takeLimit, trustedClient } from "@/lib/shared-rate-limit";

export async function POST(request: Request) {
  const config = razorpayConfig();
  if (!config) return NextResponse.json({ error: "INR checkout is unavailable here." }, { status: 503 });
  if (request.headers.get("origin") !== config.origin ||
      request.headers.get("content-type")?.split(";")[0] !== "application/json") return new NextResponse(null, { status: 403 });
  const client = trustedClient(request.headers);
  if (!await takeLimit("razorpay-checkout", client, client === "shared" ? 120 : 12, 60)) return new NextResponse(null, { status: 429 });
  const input = razorpayInput.safeParse(await limitedBody(request, 32_768).then(body => JSON.parse(body.toString("utf8"))).catch(() => null));
  if (!input.success) return NextResponse.json({ error: "Review your Indian delivery address and cart." }, { status: 400 });
  try {
    const customer = await getCurrentCustomer();
    const result = await prepareRazorpay(input.data, customer?.userId ?? null, config, razorpayClient(config));
    const headers = { "Cache-Control": "private, no-store" };
    if (!("reference" in result)) return NextResponse.json({ quote: result.revised }, { status: 409, headers });
    if (!customer) await grantGuestOrderAccess(result.reference);
    return NextResponse.json({
      reference: result.reference, providerOrderId: result.orderId, keyId: result.keyId, total: result.total, pending: result.pending,
    }, { headers });
  } catch (error) {
    return NextResponse.json({ error: error instanceof PricingError ? error.message : "Unable to verify Indian checkout. Check its status before retrying." },
      { status: error instanceof PricingError ? error.status : 503 });
  }
}
