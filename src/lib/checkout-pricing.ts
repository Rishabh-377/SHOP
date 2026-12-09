import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { z } from "zod";

const limit = 99_999_999; // Stripe's USD amount limit in cents.
export const checkoutCart = z.object({
  items: z.array(z.object({
    productId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
    quantity: z.number().int().min(1).max(99),
    variantId: z.never().optional(),
  })).min(1).max(100),
  couponCodes: z.never().optional(),
  couponCode: z.string().trim().min(1).max(64).optional(),
});

export class PricingError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message);
  }
}

export async function priceCheckout(db: Prisma.TransactionClient, cart: z.infer<typeof checkoutCart>) {
  const quantities = new Map<string, number>();
  for (const { productId, quantity } of cart.items) {
    const combined = (quantities.get(productId) ?? 0) + quantity;
    if (combined > 99) throw new PricingError("Maximum quantity per product is 99.");
    quantities.set(productId, combined);
  }
  const ids = [...quantities.keys()].sort();
  const products = await db.product.findMany({
    where: { id: { in: ids }, isActive: true },
    select: { id: true, title: true, imageUrl: true, priceInCents: true, inventoryCount: true },
  });
  const byId = new Map(products.map((product) => [product.id, product]));
  let subtotal = 0;
  const items = ids.map((id) => {
    const product = byId.get(id);
    const quantity = quantities.get(id)!;
    if (!product) throw new PricingError("A cart product is no longer available.", 404);
    if (product.inventoryCount < quantity) throw new PricingError(`${product.title} has insufficient stock.`, 409);
    if (!Number.isSafeInteger(product.priceInCents) || product.priceInCents < 1 || product.priceInCents > limit) {
      throw new PricingError("A product price is outside the supported range.");
    }
    const lineTotalInCents = product.priceInCents * quantity;
    subtotal += lineTotalInCents;
    if (subtotal > limit) throw new PricingError("Cart subtotal exceeds the supported range.");
    return { ...product, productId: product.id, quantity, lineTotalInCents };
  });

  let discount = 0;
  const coupon = cart.couponCode ? await db.coupon.findUnique({
    where: { code: cart.couponCode.toUpperCase() },
  }) : null;
  if (cart.couponCode) {
    if (!coupon?.isActive) throw new PricingError("Invalid or inactive coupon.", 404);
    if (coupon.expiresAt && coupon.expiresAt <= new Date()) throw new PricingError("This coupon has expired.");
    if (coupon.maxUses !== null && coupon.currentUses >= coupon.maxUses) {
      throw new PricingError("This coupon has reached its usage limit.", 409);
    }
    if (subtotal < coupon.minOrderInCents) throw new PricingError("Cart is below this coupon's minimum subtotal.");
    if (coupon.discountValue <= 0 || !Number.isSafeInteger(coupon.discountValue)) {
      throw new PricingError("This coupon has an invalid discount.");
    }
    if (coupon.discountType === "PERCENTAGE" && coupon.discountValue <= 100) {
      discount = Math.floor((subtotal * coupon.discountValue + 50) / 100);
    } else if (coupon.discountType === "FIXED") {
      discount = Math.min(subtotal, coupon.discountValue);
    } else {
      throw new PricingError("This coupon has an invalid discount.");
    }
  }

  const total = subtotal - discount;
  if (total < 50) throw new PricingError("Online checkout requires at least $0.50 after discounts.");
  const snapshot = {
    lines: items.map(({ productId, quantity, priceInCents }) => ({ productId, quantity, priceInCents })),
    subtotal, discount, shipping: 0, tax: 0, total, currency: "usd", couponId: coupon?.id ?? null,
  };
  const quoteHash = createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
  return { snapshot, quoteHash, items, coupon };
}

export type CheckoutSnapshot = Awaited<ReturnType<typeof priceCheckout>>["snapshot"];

export function publicCheckoutQuote(quote: Awaited<ReturnType<typeof priceCheckout>>) {
  return {
    items: quote.items, quoteHash: quote.quoteHash,
    subtotal: quote.snapshot.subtotal, discount: quote.snapshot.discount,
    shipping: quote.snapshot.shipping, tax: quote.snapshot.tax, total: quote.snapshot.total,
    currency: quote.snapshot.currency, couponCode: quote.coupon?.code,
    calculatedTotal: quote.snapshot.total,
    itemCount: quote.items.reduce((total, item) => total + item.quantity, 0),
  };
}
