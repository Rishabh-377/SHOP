import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { z } from "zod";
import { currencyOf, orderAmountLimit, roundedRatio, stripeUsdAmounts, supportedCatalogPrice } from "./money";
import { indianDestination } from "./indian-address";
import { readIndianCommerce } from "./indian-commerce";
import { indiaDate, priceIndianSale, taxClassification } from "./indian-tax";
import { merchantPinCoverage } from "./indian-shipping";

export const checkoutCart = z.object({
  items: z.array(z.object({
    productId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
    quantity: z.number().int().min(1).max(99),
    variantId: z.never().optional(),
  })).min(1).max(100),
  destination: indianDestination.optional(),
  couponCodes: z.never().optional(),
  couponCode: z.string().trim().min(1).max(64).optional(),
});

export class PricingError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const pricingProduct = {
  id: true, title: true, imageUrl: true, priceInCents: true, inventoryCount: true,
  currency: true, sku: true, description: true,
} satisfies Prisma.ProductSelect;
type PricingProduct = Prisma.ProductGetPayload<{ select: typeof pricingProduct }>;
type PricingCoupon = Prisma.CouponGetPayload<Record<string, never>>;
export interface CheckoutPricingSource {
  products(ids: string[]): Promise<PricingProduct[]>;
  coupon(code: string): Promise<PricingCoupon | null>;
  commerce(): ReturnType<typeof readIndianCommerce>;
  classifications(ids: string[], today: string): Promise<{ productId: string; effectiveFrom: string; classification: string }[]>;
  indianCatalog(): Promise<boolean>;
}

export function priceCheckout(db: Prisma.TransactionClient, cart: z.infer<typeof checkoutCart>) {
  return priceCheckoutFrom({
    products: ids => db.product.findMany({ where: { id: { in: ids }, isActive: true }, select: pricingProduct }),
    coupon: code => db.coupon.findUnique({ where: { code } }),
    commerce: () => readIndianCommerce(db),
    classifications: (ids, today) => db.productTaxClassification.findMany({
      where: { productId: { in: ids }, effectiveFrom: { lte: today } },
      orderBy: { effectiveFrom: "desc" },
      distinct: ["productId"],
    }),
    indianCatalog: async () => !!await db.indianCommerceSettings.findUnique({ where: { id: "store" }, select: { id: true } }),
  }, cart);
}

export async function priceCheckoutFrom(source: CheckoutPricingSource, cart: z.infer<typeof checkoutCart>) {
  const quantities = new Map<string, number>();
  for (const { productId, quantity } of cart.items) {
    const combined = (quantities.get(productId) ?? 0) + quantity;
    if (combined > 99) throw new PricingError("Maximum quantity per product is 99.");
    quantities.set(productId, combined);
  }
  const ids = [...quantities.keys()].sort();
  const products = await source.products(ids);
  const byId = new Map(products.map((product) => [product.id, product]));
  let subtotal = 0;
  const items = ids.map((id) => {
    const product = byId.get(id);
    const quantity = quantities.get(id)!;
    if (!product) throw new PricingError("A cart product is no longer available.", 404);
    if (product.inventoryCount < quantity) throw new PricingError(`${product.title} has insufficient stock.`, 409);
    const currency = currencyOf(product.currency);
    if (!currency || !supportedCatalogPrice(product.priceInCents, currency)) {
      throw new PricingError("A product price is outside the supported range.");
    }
    const lineTotalInCents = product.priceInCents * quantity;
    subtotal += lineTotalInCents;
    return { ...product, productId: product.id, quantity, lineTotalInCents };
  });

  const currency = currencyOf(items[0]?.currency);
  if (!currency || items.some(item => item.currency !== currency)) {
    throw new PricingError("The cart must contain products priced in one supported currency.");
  }

  if (subtotal > orderAmountLimit[currency]) throw new PricingError("Cart subtotal exceeds the supported range.");

  let discount = 0;
  const coupon = cart.couponCode ? await source.coupon(cart.couponCode.toUpperCase()) : null;
  if (cart.couponCode) {
    if (!coupon?.isActive) throw new PricingError("Invalid or inactive coupon.", 404);
    if (coupon.expiresAt && coupon.expiresAt <= new Date()) throw new PricingError("This coupon has expired.");
    if (coupon.maxUses !== null && coupon.currentUses >= coupon.maxUses) {
      throw new PricingError("This coupon has reached its usage limit.", 409);
    }
    if ((coupon.discountType === "FIXED" || coupon.minOrderInCents > 0) && coupon.currency !== currency) {
      throw new PricingError("This coupon is unavailable in the cart currency.");
    }
    if (subtotal < coupon.minOrderInCents) throw new PricingError("Cart is below this coupon's minimum subtotal.");
    if (coupon.discountValue <= 0 || !Number.isSafeInteger(coupon.discountValue)) {
      throw new PricingError("This coupon has an invalid discount.");
    }
    if (coupon.discountType === "PERCENTAGE" && coupon.discountValue <= 100) {
      discount = Number(roundedRatio(BigInt(subtotal) * BigInt(coupon.discountValue), 100n));
    } else if (coupon.discountType === "FIXED") {
      discount = Math.min(subtotal, coupon.discountValue);
    } else {
      throw new PricingError("This coupon has an invalid discount.");
    }
  }

  if (currency === "inr") {
    const destination = cart.destination;
    if (!destination) throw new PricingError("Enter an Indian shipping state and PIN to get a quote.");
    const settings = await source.commerce();
    if (!settings) throw new PricingError("Indian commerce configuration requires merchant review.", 409);
    const shipping = merchantPinCoverage(settings.shipping, destination, subtotal - discount);
    if (!shipping) throw new PricingError("Delivery is unavailable for this state and PIN.", 422);
    const today = indiaDate(new Date());
    const rates = await source.classifications(ids, today);
    const classifications = new Map(rates.map(rate => [rate.productId, rate]));
    const inputs = items.map(item => {
      const row = classifications.get(item.id);
      const classification = row && taxClassification.safeParse(JSON.parse(row.classification));
      if (!classification || !classification.success || row.effectiveFrom !== classification.data.effectiveFrom) {
        throw new PricingError("A product tax classification requires merchant review.", 409);
      }
      return { amount: item.lineTotalInCents, classification: classification.data };
    });
    let tax;
    try {
      tax = priceIndianSale({ merchant: settings.merchant, destination: destination.state, lines: inputs,
        discount, shipping: shipping.price });
    } catch (error) {
      throw new PricingError(error instanceof Error ? error.message : "GST requires merchant review.", 409);
    }
    const domestic = { revision: settings.revision, supplier: settings.merchant, destination, delivery: shipping,
      taxable: tax.taxable, components: { cgst: tax.cgst, sgst: tax.sgst, utgst: tax.utgst, igst: tax.igst },
      shippingTax: tax.shipping };
    const snapshot = {
      version: 1, subtotal, discount, shipping: shipping.price, tax: tax.tax, total: tax.total, currency,
      couponId: coupon?.id ?? null, domestic,
      lines: items.map(({ productId, quantity, priceInCents, title, sku, description }, index) =>
        ({ productId, quantity, priceInCents, title, sku, description, gst: tax.lines[index] })),
    };
    const quoteHash = createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
    return { snapshot, quoteHash, items, coupon };
  }
  if (cart.destination) throw new PricingError("USD checkout only supports US shipping.");
  if (await source.indianCatalog()) {
    throw new PricingError("These USD listings are unavailable in the Indian storefront.", 409);
  }
  const total = subtotal - discount;
  if (total < stripeUsdAmounts.minimum) throw new PricingError("Online checkout requires at least $0.50 after discounts.");
  if (total > stripeUsdAmounts.maximum) throw new PricingError("This USD payment exceeds the online provider limit.");
  const snapshot = {
    lines: items.map(({ productId, quantity, priceInCents }) => ({ productId, quantity, priceInCents })),
    subtotal, discount, shipping: 0, tax: 0, total, currency, couponId: coupon?.id ?? null,
  };
  const quoteHash = createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
  return { snapshot, quoteHash, items, coupon };
}

export type CheckoutSnapshot = Awaited<ReturnType<typeof priceCheckout>>["snapshot"];

export function publicCheckoutQuote(quote: Awaited<ReturnType<typeof priceCheckout>>) {
  const domestic = "domestic" in quote.snapshot ? quote.snapshot.domestic : undefined;
  return {
    items: quote.items.map(({ productId, title, imageUrl, quantity, priceInCents, lineTotalInCents, inventoryCount, currency }) =>
      ({ productId, title, imageUrl, quantity, priceInCents, lineTotalInCents, inventoryCount, currency })), quoteHash: quote.quoteHash,
    subtotal: quote.snapshot.subtotal, discount: quote.snapshot.discount,
    shipping: quote.snapshot.shipping, tax: quote.snapshot.tax, total: quote.snapshot.total,
    currency: quote.snapshot.currency,
    domestic: domestic && {
      inclusive: domestic.supplier.priceMode === "INCLUSIVE",
      components: domestic.components, taxable: domestic.taxable,
      estimatedDays: domestic.delivery.estimatedDays,
    },
    couponCode: quote.coupon?.code,
    calculatedTotal: quote.snapshot.total,
    itemCount: quote.items.reduce((total, item) => total + item.quantity, 0),
  };
}
