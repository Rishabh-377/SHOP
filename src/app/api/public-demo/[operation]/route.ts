import { NextResponse } from "next/server";
import { z } from "zod";
import { checkoutCart, priceCheckout, priceCheckoutFrom, PricingError, publicCheckoutQuote } from "@/lib/checkout-pricing";
import { demoPricingSource } from "@/lib/public-demo/catalog";
import { prisma } from "@/lib/prisma";
import { currentDemoSession, demoBrandSchema, demoCookie, demoCookieOptions, newDemoSession, sealDemoSession } from "@/lib/public-demo/session";
import { DemoRequestError, readDemoRequest, runDemoOperation } from "@/lib/public-demo/security";
import { bundledPublicDemo, publicDemoRequested, validatePublicDemo } from "../../../../../scripts/public-demo-config.cjs";
import { verifyPublicDemoDatabase } from "../../../../../scripts/public-demo-database.cjs";

export const dynamic = "force-dynamic";
const cartSchema = checkoutCart.extend({
  items: z.array(z.object({ productId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/), quantity: z.number().int().min(1).max(10) }).strict()).min(1).max(8),
}).strict();
const checkoutSchema = cartSchema.extend({ quoteHash: z.string().regex(/^[a-f0-9]{64}$/), requestId: z.uuid() }).strict();
function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" } });
}
export async function POST(request: Request, context: { params: Promise<{ operation: string }> }) {
  if (!publicDemoRequested()) return json({ error: "Not found." }, 404);
  return runDemoOperation(request, () => handlePost(request, context));
}
async function handlePost(request: Request, context: { params: Promise<{ operation: string }> }) {
  try {
    if (validatePublicDemo().postgres) await verifyPublicDemoDatabase();
    const body = await readDemoRequest(request);
    const price = (cart: z.infer<typeof cartSchema>) => bundledPublicDemo()
      ? priceCheckoutFrom(demoPricingSource, cart) : priceCheckout(prisma, cart);
    const { operation } = await context.params;
    if (operation === "quote") {
      const cart = cartSchema.parse(body);
      if (!cart.destination) throw new DemoRequestError(400, "Choose a demo delivery location.");
      const quote = await price(cart);
      if (quote.snapshot.currency !== "inr") throw new DemoRequestError(409, "Demo catalog unavailable.");
      return json(publicCheckoutQuote(quote));
    }
    let session = await currentDemoSession() ?? newDemoSession();
    if (operation === "session") {
      z.object({}).strict().parse(body);
    } else if (operation === "reset") {
      z.object({}).strict().parse(body);
      session = newDemoSession();
    } else if (operation === "brand") {
      session.brand = demoBrandSchema.parse(body);
    } else if (operation === "checkout") {
      const input = checkoutSchema.parse(body);
      if (!input.destination) throw new DemoRequestError(400, "Choose a demo delivery location.");
      const previous = session.orders.find(order => order.requestId === input.requestId);
      if (!previous) {
        const quote = await price(input);
        if (quote.snapshot.currency !== "inr" || quote.quoteHash !== input.quoteHash)
          throw new DemoRequestError(409, "The quote changed. Review your cart again.");
        session.orders = [{
          id: crypto.randomUUID(), requestId: input.requestId, createdAt: new Date().toISOString(),
          lines: quote.items.map(item => ({ title: item.title.slice(0, 120), quantity: item.quantity, amount: item.lineTotalInCents })),
          subtotal: quote.snapshot.subtotal, shipping: quote.snapshot.shipping, tax: quote.snapshot.tax,
          total: quote.snapshot.total, state: input.destination.state, postalCode: input.destination.postalCode,
        }, ...session.orders].slice(0, 3);
      }
    } else return json({ error: "Not found." }, 404);
    const token = await sealDemoSession(session);
    const response = json({ session });
    response.cookies.set(demoCookie, token, demoCookieOptions);
    return response;
  } catch (error) {
    if (error instanceof DemoRequestError || error instanceof PricingError) return json({ error: error.message }, error.status);
    if (error instanceof z.ZodError) return json({ error: "Invalid demo request." }, 400);
    return json({ error: "Demo temporarily unavailable." }, 503);
  }
}
