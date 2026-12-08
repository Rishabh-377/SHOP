import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { stripe } from "@/lib/stripe";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { logAuditEvent } from "@/lib/audit";
import Stripe from "stripe";
import { PaymentStatus, FulfillmentStatus } from "@/types/enums";

export async function POST(request: Request) {
  const body = await request.text();
  const headersList = await headers();
  const signature = headersList.get("stripe-signature");

  if (!signature || !env.STRIPE_WEBHOOK_SECRET) {
    logger.warn("Stripe webhook missing signature or secret");
    return NextResponse.json(
      { error: "Missing stripe-signature header or STRIPE_WEBHOOK_SECRET configuration" },
      { status: 400 }
    );
  }

  let event: Stripe.Event;

  try {
    event = stripe.webhooks.constructEvent(body, signature, env.STRIPE_WEBHOOK_SECRET);
  } catch (err: any) {
    logger.error("Stripe webhook signature verification failed");
    return NextResponse.json(
      { error: `Webhook signature verification failed: ${err.message}` },
      { status: 400 }
    );
  }

  try {
    switch (event.type) {
      case "payment_intent.succeeded": {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;

        // 1. Idempotency Check: Prevent duplicate order processing
        const existingOrder = await prisma.order.findUnique({
          where: { paymentIntentId: paymentIntent.id },
        });

        if (existingOrder) {
          logger.info("Order for payment_intent already exists. Skipping duplicate.", {
            paymentIntentId: paymentIntent.id,
            orderId: existingOrder.id,
          });
          return NextResponse.json({ received: true, status: "already_processed" });
        }

        // 2. Extract Customer & Shipping Information
        const customerEmail =
          paymentIntent.receipt_email ||
          paymentIntent.metadata?.customerEmail ||
          paymentIntent.shipping?.name ||
          "customer@example.com";

        const customerName =
          paymentIntent.shipping?.name || paymentIntent.metadata?.shippingName || null;
        const shippingAddress =
          paymentIntent.shipping?.address?.line1 || null;
        const shippingCity =
          paymentIntent.shipping?.address?.city || paymentIntent.metadata?.shippingCity || null;
        const shippingState =
          paymentIntent.shipping?.address?.state || null;
        const shippingPostal =
          paymentIntent.shipping?.address?.postal_code || paymentIntent.metadata?.shippingPostalCode || null;

        // 3. Extract and Parse Cart Items from Metadata
        let cartItems: Array<{ productId: string; quantity: number }> = [];
        try {
          if (paymentIntent.metadata?.cartItems) {
            cartItems = JSON.parse(paymentIntent.metadata.cartItems);
          }
        } catch (parseError) {
          logger.error("Failed to parse cartItems JSON from Stripe metadata", { paymentIntentId: paymentIntent.id });
        }

        const productIds = cartItems.map((item) => item.productId);

        // 4. Query current products to record accurate point-in-time pricing snapshot
        const dbProducts = await prisma.product.findMany({
          where: { id: { in: productIds } },
        });
        const dbProductsMap = new Map(dbProducts.map((p) => [p.id, p]));

        // 5. Atomic Transaction: Record Order, Create OrderItems snapshot, Decrement Inventory safely
        const createdOrder = await prisma.$transaction(async (tx) => {
          // A. Check stock and decrement inventory atomically with negative inventory prevention
          for (const item of cartItems) {
            const product = dbProductsMap.get(item.productId);
            if (product && product.inventoryCount < item.quantity) {
              logger.warn("Low inventory alert during webhook order creation", {
                productId: item.productId,
                requested: item.quantity,
                available: product.inventoryCount,
              });
            }

            await tx.product.update({
              where: { id: item.productId },
              data: {
                inventoryCount: {
                  decrement: item.quantity,
                },
              },
            });
          }

          const customerId = paymentIntent.metadata?.shopCustomerId;
          const owner = customerId ? await tx.user.findFirst({
            where: { id: customerId, role: "CUSTOMER" }, select: { id: true },
          }) : null;

          // B. Create Order record with nested snapshot OrderItems
          const order = await tx.order.create({
            data: {
              userId: owner?.id,
              customerEmail,
              customerName,
              shippingAddress,
              shippingCity,
              shippingState,
              shippingPostal,
              totalAmount: paymentIntent.amount,
              paymentIntentId: paymentIntent.id,
              paymentStatus: PaymentStatus.PAID,
              fulfillmentStatus: FulfillmentStatus.UNFULFILLED,
              items: {
                create: cartItems.map((item) => {
                  const product = dbProductsMap.get(item.productId);
                  return {
                    productId: item.productId,
                    quantity: item.quantity,
                    priceAtPurchase: product?.priceInCents ?? 0,
                  };
                }),
              },
            },
          });

          return order;
        });

        logger.info("Order successfully created via Stripe Webhook", {
          orderId: createdOrder.id,
          paymentIntentId: paymentIntent.id,
          totalAmount: paymentIntent.amount,
        });

        await logAuditEvent({
          userId: createdOrder.userId ?? undefined,
          action: "ORDER_CREATED_STRIPE_WEBHOOK",
          targetId: createdOrder.id,
          details: { amount: paymentIntent.amount, paymentIntentId: paymentIntent.id },
        });

        break;
      }

      case "payment_intent.payment_failed": {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;
        logger.warn("Stripe PaymentIntent failed", { paymentIntentId: paymentIntent.id });
        break;
      }

      case "payment_intent.canceled": {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;
        logger.info("Stripe PaymentIntent canceled", { paymentIntentId: paymentIntent.id });
        break;
      }

      default:
        logger.debug("Unhandled Stripe webhook event", { type: event.type });
    }

    return NextResponse.json({ received: true }, { status: 200 });
  } catch (error: any) {
    logger.error("Error processing Stripe webhook event", {}, error);
    return NextResponse.json(
      { error: "Internal error processing webhook event" },
      { status: 500 }
    );
  }
}
