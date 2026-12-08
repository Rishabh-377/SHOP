import { getCurrentCustomer } from "@/lib/auth";
import { grantGuestOrderAccess } from "@/lib/order-access";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { stripe } from "@/lib/stripe";
import { CheckoutRequestSchema } from "@/lib/validation";
import { checkRateLimit } from "@/lib/rateLimit";
import { logger } from "@/lib/logger";

export async function POST(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return NextResponse.json({ error: "Expected a JSON request" }, { status: 415 });
  }

  // 1. Rate Limiting Check (10 checkout creations per minute per IP)
  const clientIp = request.headers.get("x-forwarded-for")?.split(",")[0] || "unknown_client";
  const rateLimitResult = checkRateLimit(`checkout_${clientIp}`, { limit: 10, windowMs: 60 * 1000 });

  if (!rateLimitResult.success) {
    logger.warn("Checkout rate limit exceeded");
    return NextResponse.json(
      { error: "Too many checkout requests. Please wait a moment and try again." },
      { status: 429, headers: { "Retry-After": rateLimitResult.reset.toString() } }
    );
  }

  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Malformed JSON in request payload" },
        { status: 400 }
      );
    }

    // 2. Strict Input Validation via Zod
    const parseResult = CheckoutRequestSchema.safeParse(body);
    if (!parseResult.success) {
      return NextResponse.json(
        { error: parseResult.error.issues[0].message },
        { status: 400 }
      );
    }

    const { items, customerEmail, shippingInfo } = parseResult.data;

    // Consolidate duplicate product entries
    const requestedQuantities = new Map<string, number>();
    for (const item of items) {
      const current = requestedQuantities.get(item.productId) ?? 0;
      requestedQuantities.set(item.productId, current + item.quantity);
    }

    const productIds = Array.from(requestedQuantities.keys());

    // 3. Query Database for Authoritative Product Prices & Real-Time Stock
    const dbProducts = await prisma.product.findMany({
      where: {
        id: { in: productIds },
        isActive: true,
      },
    });

    const dbProductsMap = new Map(dbProducts.map((p) => [p.id, p]));

    // 4. Verify Product Existence & Stock Availability
    const validationErrors: string[] = [];
    let calculatedTotal = 0;
    const itemsSummary: Array<{ id: string; title: string; qty: number; price: number }> = [];

    for (const [productId, quantity] of requestedQuantities.entries()) {
      const product = dbProductsMap.get(productId);

      if (!product) {
        validationErrors.push(`Product with ID '${productId}' is no longer available.`);
        continue;
      }

      if (product.inventoryCount < quantity) {
        validationErrors.push(
          `Insufficient stock for '${product.title}'. Only ${product.inventoryCount} unit(s) left.`
        );
        continue;
      }

      const lineTotal = product.priceInCents * quantity;
      calculatedTotal += lineTotal;

      itemsSummary.push({
        id: product.id,
        title: product.title,
        qty: quantity,
        price: product.priceInCents,
      });
    }

    if (validationErrors.length > 0) {
      return NextResponse.json(
        { error: validationErrors.join(" ") },
        { status: 400 }
      );
    }

    if (calculatedTotal <= 0) {
      return NextResponse.json(
        { error: "Calculated order total must be greater than zero" },
        { status: 400 }
      );
    }

    // 5. Create Stripe PaymentIntent with Authoritative Total & Rich Metadata
    const customer = await getCurrentCustomer();
    const paymentIntent = await stripe.paymentIntents.create({
      amount: calculatedTotal,
      currency: "usd",
      automatic_payment_methods: {
        enabled: true,
      },
      metadata: {
        shopCustomerId: customer?.userId ?? "",
        customerEmail: customerEmail || "",
        shippingName: shippingInfo?.name || "",
        shippingCity: shippingInfo?.city || "",
        shippingPostalCode: shippingInfo?.postalCode || "",
        cartItems: JSON.stringify(
          Array.from(requestedQuantities.entries()).map(([productId, quantity]) => ({
            productId,
            quantity,
          }))
        ),
      },
    });

    if (!paymentIntent.client_secret) {
      throw new Error("Stripe failed to return a client secret");
    }

    if (!customer) await grantGuestOrderAccess(paymentIntent.id);

    logger.info("Created Stripe PaymentIntent", {
      paymentIntentId: paymentIntent.id,
      amountInCents: calculatedTotal,
      itemCount: items.length,
    });

    return NextResponse.json(
      {
        clientSecret: paymentIntent.client_secret,
        paymentIntentId: paymentIntent.id,
        totalAmount: calculatedTotal,
      },
      { status: 200, headers: { "Cache-Control": "private, no-store" } }
    );
  } catch {
    logger.error("Checkout creation error");
    return NextResponse.json(
      { error: "Failed to initialize payment session. Please try again." },
      { status: 500 }
    );
  }
}
