import type { Prisma } from "@/generated/prisma/client";
import { z } from "zod";
import { indianShippingSettings } from "./indian-shipping";
import { indianTaxSettings, moneyField, taxClassification } from "./indian-tax";
import type { FreshGuard } from "./staff-security";
import { staffAllowed } from "./staff-permissions";
import { catalogPriceLimit } from "./money";
import { stockTransaction } from "./stock-transaction";

export const indianCommerceSettings = z.object({ merchant: indianTaxSettings, shipping: indianShippingSettings });

export async function catalogCurrency(db: Pick<Prisma.TransactionClient, "indianCommerceSettings">) {
  return await db.indianCommerceSettings.findUnique({ where: { id: "store" }, select: { id: true } }) ? "inr" : "usd";
}

export async function readIndianCommerce(db: Pick<Prisma.TransactionClient, "indianCommerceSettings">) {
  const row = await db.indianCommerceSettings.findUnique({ where: { id: "store" } });
  if (!row) return null;
  try {
    const settings = indianCommerceSettings.safeParse(JSON.parse(row.configuration));
    return settings.success ? { ...settings.data, revision: row.revision } : null;
  } catch {
    return null;
  }
}

const cutoverInput = z.object({
  confirm: z.literal("REPRICE USD CATALOG IN INR"),
  products: z.array(z.object({ id: z.string().min(1).max(128), price: moneyField.min(1).max(catalogPriceLimit.inr),
    compareAt: moneyField.max(catalogPriceLimit.inr).nullable() }).refine(product => product.compareAt === null || product.compareAt > product.price)).max(200),
  disableCouponCodes: z.array(z.string().min(1).max(64)).max(200),
});

async function cutoverCatalog(tx: Prisma.TransactionClient, input: z.output<typeof cutoverInput>) {
  if (await tx.checkoutAttempt.count({ where: { status: { notIn: ["PAID", "CANCELLED"] } } }) ||
      await tx.product.count({ where: { reservedCount: { not: 0 } } })) return false;
  if (await tx.product.count({ where: { isActive: true, currency: { notIn: ["usd", "inr"] } } })) return false;
  const usdScope = { isActive: true, currency: "usd" };
  const products = await tx.product.findMany({ where: usdScope, select: { id: true }, take: 201 });
  const repricing = new Map(input.products.map(product => [product.id, product]));
  if (products.length !== input.products.length || repricing.size !== products.length || products.some(product => !repricing.has(product.id))) return false;
  const couponScope = { isActive: true, currency: "usd", OR: [{ discountType: "FIXED" }, { minOrderInCents: { gt: 0 } }] };
  const coupons = await tx.coupon.findMany({ where: couponScope, select: { code: true }, take: 201 });
  const disable = new Set(input.disableCouponCodes);
  if (coupons.length !== input.disableCouponCodes.length || disable.size !== coupons.length || coupons.some(coupon => !disable.has(coupon.code))) return false;
  for (const id of [...repricing.keys()].sort()) {
    const product = repricing.get(id)!;
    await tx.product.update({ where: { id }, data: { currency: "inr", priceInCents: product.price, compareAtCents: product.compareAt } });
  }
  await tx.coupon.updateMany({ where: couponScope, data: { isActive: false } });
  return true;
}

export async function saveIndianCommerce(input: unknown, actorId: string, guard: FreshGuard, cutover?: unknown) {
  const parsed = indianCommerceSettings.safeParse(input);
  const conversion = cutover === undefined ? undefined : cutoverInput.safeParse(cutover);
  if (!parsed.success || (conversion && !conversion.success)) return false;
  return stockTransaction(async tx => {
    if (!await guard(tx) || !await staffAllowed(tx, actorId, "settings.write")) return false;
    const saved = await readIndianCommerce(tx);
    if (!saved) {
      if (await tx.indianCommerceSettings.findUnique({ where: { id: "store" }, select: { id: true } })) return false;
      if (conversion?.success) {
        if (!await cutoverCatalog(tx, conversion.data)) return false;
      } else if (await tx.order.count() || await tx.checkoutAttempt.count() ||
          await tx.product.count({ where: { isActive: true, currency: { not: "inr" } } }) ||
          await tx.coupon.count({ where: { isActive: true, currency: { not: "inr" },
            OR: [{ discountType: "FIXED" }, { minOrderInCents: { gt: 0 } }] } })) return false;
    } else if (conversion) return false;
    if (saved && await tx.order.count({ where: { currency: "inr" } }) &&
        (parsed.data.merchant.gstin !== saved.merchant.gstin ||
          parsed.data.merchant.supplierState !== saved.merchant.supplierState ||
          parsed.data.merchant.registration !== saved.merchant.registration)) return false;
    const configuration = JSON.stringify(parsed.data);
    await tx.indianCommerceSettings.upsert({ where: { id: "store" },
      create: { id: "store", configuration }, update: { configuration, revision: { increment: 1 } } });
    await tx.auditLog.create({ data: { userId: actorId, action: conversion ? "CATALOG_CURRENCY_CUTOVER" : "INDIAN_COMMERCE_SETTINGS_UPDATED", targetId: "store",
      details: conversion?.success ? JSON.stringify({ currency: "inr", products: conversion.data.products.length,
        couponsDisabled: conversion.data.disableCouponCodes.length }) : undefined } });
    return true;
  }, true);
}

export async function addTaxClassification(productId: string, input: unknown, actorId: string, guard: FreshGuard) {
  const parsed = taxClassification.safeParse(input);
  if (!parsed.success) return false;
  return stockTransaction(async tx => {
    if (!await guard(tx) || !await staffAllowed(tx, actorId, "settings.write") ||
        !await tx.product.findFirst({ where: { id: productId, currency: "inr" }, select: { id: true } })) return false;
    const effectiveFrom = parsed.data.effectiveFrom;
    if (await tx.productTaxClassification.findUnique({ where: { productId_effectiveFrom: { productId, effectiveFrom } } })) return false;
    await tx.productTaxClassification.create({ data: { productId, effectiveFrom, classification: JSON.stringify(parsed.data) } });
    await tx.auditLog.create({ data: { userId: actorId, action: "PRODUCT_TAX_CLASSIFICATION_ADDED", targetId: productId,
      details: JSON.stringify({ effectiveFrom, hsn: parsed.data.hsn }) } });
    return true;
  }, true);
}
