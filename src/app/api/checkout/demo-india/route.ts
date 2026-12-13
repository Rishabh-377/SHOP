import { NextResponse } from "next/server";
import { getCurrentCustomer } from "@/lib/auth";
import { PricingError } from "@/lib/checkout-pricing";
import { completeIndiaDemoOrder, demoOrderInput } from "@/lib/india-demo-order";
import { localIndiaDemo } from "@/lib/local-demo-mode";
import { takeLimit } from "@/lib/shared-rate-limit";

export async function POST(request: Request) {
  if (!localIndiaDemo()) return new NextResponse(null, { status: 404 });
  if (request.headers.get("origin") !== "http://127.0.0.1:3101" ||
      request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return new NextResponse(null, { status: 403 });
  }
  const customer = await getCurrentCustomer();
  if (!customer) return NextResponse.json({ error: "Sign in to a synthetic demo account." }, { status: 401 });
  if (!await takeLimit("india-demo-checkout", customer.userId, 12, 60)) return new NextResponse(null, { status: 429 });
  const input = demoOrderInput.safeParse(await request.json().catch(() => null));
  if (!input.success) return NextResponse.json({ error: "Review the cart and choose a saved Indian address." }, { status: 400 });
  try {
    const id = await completeIndiaDemoOrder(input.data, customer.userId);
    return NextResponse.json({ id }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof PricingError ? error.message : "Unable to place the synthetic order." },
      { status: error instanceof PricingError ? error.status : 503 });
  }
}
