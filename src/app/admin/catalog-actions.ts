"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentAdmin } from "@/lib/auth";
import { stockTransaction } from "@/lib/stock-transaction";
import { authorizeStaffMutation } from "@/lib/staff-security";
import { catalogCurrency } from "@/lib/indian-commerce";
import { catalogPriceLimit, currencyOf } from "@/lib/money";
import { logAuditEvent } from "@/lib/audit";

function integer(form: FormData, key: string, fallback: number | null) {
  const value = form.get(key);
  if (value === "" || value === null) return fallback;
  return typeof value === "string" && /^\d{1,9}$/.test(value) ? Number(value) : NaN;
}

const priorCoupon = z.object({
  discountType: z.string(), discountValue: z.number().int(), minOrderInCents: z.number().int(), isActive: z.boolean(),
});

function couponState(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || value.length > 256) return undefined;
  try { return priorCoupon.safeParse(JSON.parse(value)).data; } catch { return undefined; }
}

const couponInput = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{1,31}$/),
  discountType: z.enum(["PERCENTAGE", "FIXED"]),
  discountValue: z.number().int().min(1).max(catalogPriceLimit.inr),
  minOrderInCents: z.number().int().min(0).max(catalogPriceLimit.inr),
  maxUses: z.number().int().min(1).max(2147483647).nullable(),
  expiresAt: z.date().nullable(),
  isActive: z.boolean(),
}).refine((data) => data.discountType !== "PERCENTAGE" || data.discountValue <= 100);

export async function saveCoupon(form: FormData) {
  const admin = await getCurrentAdmin("coupons.write");
  if (!admin) redirect("/admin/login");
  const id = form.get("id");
  const expiration = form.get("expiration");
  const parsed = couponInput.safeParse({
    code: form.get("code"), discountType: form.get("discountType"),
    discountValue: integer(form, "discountValue", null), minOrderInCents: integer(form, "minimum", 0),
    maxUses: integer(form, "limit", null), isActive: form.get("isActive") === "on",
    expiresAt: expiration === "" || expiration === null ? null :
      typeof expiration === "string" && /^\d{4}-\d{2}-\d{2}$/.test(expiration)
        ? new Date(`${expiration}T23:59:59.999Z`) : new Date(NaN),
  });
  if (!parsed.success || typeof id !== "string" || id.length > 128) redirect("/admin/coupons?result=invalid");
  const currency = currencyOf(form.get("currency"));
  const revision = form.get("revision");
  const expected = couponState(form.get("expected"));
  if (!currency || (id && (!expected || typeof revision !== "string" || !Number.isFinite(Date.parse(revision))))) {
    redirect("/admin/coupons?result=stale");
  }
  const data = parsed.data;
  const monetary = data.discountType === "FIXED" || data.minOrderInCents > 0;
  if (data.minOrderInCents > catalogPriceLimit[currency] ||
      (data.discountType === "FIXED" && data.discountValue > catalogPriceLimit[currency])) redirect("/admin/coupons?result=invalid");
  let saved = false;
  try {
    saved = await stockTransaction(async tx => {
      if (!await authorizeStaffMutation(tx, admin, "coupons.write")) return false;
      const current = await catalogCurrency(tx);
      if (!id) {
        if (monetary && currency !== current) return false;
        return !!await tx.coupon.create({ data: { ...data, currency: current } });
      }
      if (monetary && data.isActive && currency !== current) return false;
      return (await tx.coupon.updateMany({
        where: { id, currency, updatedAt: new Date(String(revision)), ...expected,
          ...(data.maxUses === null ? {} : { currentUses: { lte: data.maxUses } }) },
        data,
      })).count === 1;
    }, true);
  } catch {
    // Duplicate codes and concurrent conflicts leave existing usage and holds intact.
  }
  if (!saved) redirect("/admin/coupons?result=conflict");
  await logAuditEvent({ userId: admin.userId, action: id ? "COUPON_UPDATED" : "COUPON_CREATED", details: { code: data.code } });
  revalidatePath("/admin/coupons");
  redirect("/admin/coupons?result=saved");
}

const categoryInput = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(320),
});

export async function saveCategory(form: FormData) {
  const admin = await getCurrentAdmin("categories.write");
  if (!admin) redirect("/admin/login");
  const id = form.get("id");
  const parsed = categoryInput.safeParse({ name: form.get("name"), description: form.get("description") });
  if (!parsed.success || typeof id !== "string" || id.length > 128) redirect("/admin/categories?result=invalid");
  const slug = parsed.data.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (!id && !slug) redirect("/admin/categories?result=invalid");
  let saved = false;
  try {
    saved = await stockTransaction(async tx => {
      if (!await authorizeStaffMutation(tx, admin, "categories.write")) return false;
      return id ? (await tx.category.updateMany({ where: { id }, data: parsed.data })).count === 1
        : !!await tx.category.create({ data: { ...parsed.data, slug } });
    });
  } catch {
    // Preserve the existing category and product relationships on a conflict.
  }
  if (!saved) redirect("/admin/categories?result=conflict");
  await logAuditEvent({ userId: admin.userId, action: id ? "CATEGORY_UPDATED" : "CATEGORY_CREATED" });
  revalidatePath("/");
  redirect("/admin/categories?result=saved");
}

export async function assignProductCategory(form: FormData) {
  const admin = await getCurrentAdmin("categories.write");
  if (!admin) redirect("/admin/login");
  const ids = z.tuple([z.string().min(1).max(128), z.string().max(128)]).safeParse([
    form.get("productId"), form.get("categoryId"),
  ]);
  if (!ids.success) redirect("/admin/categories?result=invalid");
  const [id, categoryId] = ids.data;
  let saved = false;
  try {
    saved = await stockTransaction(async tx => {
      if (!await authorizeStaffMutation(tx, admin, "categories.write")) return false;
      return (await tx.product.updateMany({ where: { id }, data: { categoryId: categoryId || null } })).count === 1;
    });
  } catch {
    // Prisma enforces the category foreign key if a category changes concurrently.
  }
  if (!saved) redirect("/admin/categories?result=conflict");
  await logAuditEvent({ userId: admin.userId, action: "PRODUCT_CATEGORY_UPDATED", targetId: id });
  revalidatePath("/");
  redirect("/admin/categories?result=saved");
}
