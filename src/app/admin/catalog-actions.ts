"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentAdmin } from "@/lib/auth";
import { stockTransaction } from "@/lib/stock-transaction";
import { authorizeStaffMutation } from "@/lib/staff-security";
import { logAuditEvent } from "@/lib/audit";

function integer(form: FormData, key: string, fallback: number | null) {
  const value = form.get(key);
  if (value === "" || value === null) return fallback;
  return typeof value === "string" && /^\d{1,9}$/.test(value) ? Number(value) : NaN;
}

const couponInput = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{1,31}$/),
  discountType: z.enum(["PERCENTAGE", "FIXED"]),
  discountValue: z.number().int().min(1).max(99999999),
  minOrderInCents: z.number().int().min(0).max(99999999),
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
  const data = parsed.data;
  let saved = false;
  try {
    saved = await stockTransaction(async tx => {
      if (!await authorizeStaffMutation(tx, admin, "coupons.write")) return false;
      const configured = !id && await tx.indianCommerceSettings.findUnique({ where: { id: "store" }, select: { id: true } });
      return id ? (await tx.coupon.updateMany({
        where: { id, ...(data.maxUses === null ? {} : { currentUses: { lte: data.maxUses } }) },
        data,
      })).count === 1 : !!await tx.coupon.create({ data: { ...data, currency: configured ? "inr" : "usd" } });
    });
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
