"use server";

import { catalogCurrency } from "@/lib/indian-commerce";
import { currencyOf, supportedCatalogPrice } from "@/lib/money";
import { isTrustedCatalogImage } from "@/lib/catalog-images";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { setStaffChallengeCookie, clearAdminSessionCookie, getCurrentAdmin } from "@/lib/auth";
import { updateOnHandStock } from "@/lib/admin-stock";
import { staffPermissions } from "@/lib/staff-permissions";
import { startStaffChallenge, revokePresentedStaffSession, prepareFreshGuard, CHALLENGE_COOKIE, STAFF_COOKIE,
  authorizeStaffMutation, staffMutationGuard } from "@/lib/staff-security";
import { getLoginRedirect } from "@/lib/login-redirect";
import { logAuditEvent } from "@/lib/audit";
import { logger } from "@/lib/logger";
import { cookies, headers } from "next/headers";
import { takeLimit, trustedClient } from "@/lib/shared-rate-limit";
import { AdminLoginSchema, CreateProductSchema, UpdateProductSchema } from "@/lib/validation";
import { attachExpiredCheckoutIntent, cleanExpiredReservations } from "@/lib/reservation-cleanup";
import type { FulfillmentStatus } from "@/types/enums";
import { recordInventory } from "@/lib/inventory-movements";
import { stockTransaction } from "@/lib/stock-transaction";
import { recordFulfillment } from "@/lib/fulfillment";

const invalidAdminCredentials = { error: "Invalid email or administrative password." };
// Give unknown identities the same bcrypt work factor as provisioned administrators.
const unknownAdminPasswordHash = "$2b$12$xZloSGqIERrFTF/7ljKAQuIbT4zAnyIXE6UmtpnbwQrhbFJtqhmIW";

export async function loginAdmin(_previousState: unknown, formData: FormData) {
  const credentials = AdminLoginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("passcode"),
  });
  if (!credentials.success) return invalidAdminCredentials;

  const { email, password } = credentials.data;
  if (!await takeLimit("admin-login-origin", trustedClient(await headers()), 120, 60) ||
      !await takeLimit("admin-login-account", email, 5, 60)) {
    return invalidAdminCredentials;
  }

  try {
    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, role: true, passwordHash: true, staffRole: true,
        staffVersion: true, staffDisabledAt: true, staffMustChangePassword: true },
    });
    const passwordMatches = await bcrypt.compare(password, user?.passwordHash ?? unknownAdminPasswordHash);
    if (!user || user.role !== "ADMIN" || !passwordMatches || user.staffDisabledAt || !staffPermissions(user.staffRole).length) {
      return invalidAdminCredentials;
    }

    const token = await startStaffChallenge({ userId: user.id, version: user.staffVersion }, user.staffMustChangePassword,
      getLoginRedirect(formData.get("from"), "admin"));
    if (!token) return invalidAdminCredentials;
    await clearAdminSessionCookie();
    await setStaffChallengeCookie(token);
  } catch {
    logger.error("admin_login_unavailable");
    return invalidAdminCredentials;
  }

  redirect("/admin/login/verify");
}

/**
 * Enterprise Admin Logout Action
 */
export async function logoutAdmin() {
  const store = await cookies();
  let destination = "/admin/login";
  try {
    await revokePresentedStaffSession(store.get(STAFF_COOKIE)?.value, store.get(CHALLENGE_COOKIE)?.value);
  } catch {
    logger.error("staff_logout_revocation_unconfirmed");
    destination = "/admin/login?logout=unconfirmed";
  } finally {
    await clearAdminSessionCookie();
  }

  redirect(destination);
}

/**
 * Toggle/Update Order Fulfillment Status with Audit Logging
 */
export async function updateOrderFulfillmentStatus(orderId: string, newStatus: FulfillmentStatus,
  shipment?: { carrier: string; tracking: string; note: string }) {
  const admin = await getCurrentAdmin("fulfillment.write");
  if (!admin) return { error: "Administrator access is required." };
  if (typeof orderId !== "string" || orderId.length > 128 ||
      (shipment && (typeof shipment.carrier !== "string" || typeof shipment.tracking !== "string" ||
        typeof shipment.note !== "string"))) return { error: "Invalid fulfillment details." };
  try {
    if (!await recordFulfillment({ orderId, actor: admin.userId, status: newStatus, carrier: shipment?.carrier, tracking: shipment?.tracking, note: shipment?.note }, staffMutationGuard(admin, "fulfillment.write"))) {
      return { error: "This change is unavailable. Review payment, refund and shipment details." };
    }
    revalidatePath("/admin/orders");
    revalidatePath("/admin");
    revalidatePath("/orders/[id]", "page");
    return { success: true, status: newStatus };
  } catch {
    logger.error("fulfillment_transition_failed");
    return { error: "Unable to update order fulfillment." };
  }
}

/**
 * Create New Product with Zod Validation & Slug Generation
 */
export async function createProduct(prevState: any, formData: FormData) {
  const admin = await getCurrentAdmin("products.write");
  if (!admin) {
    return { error: "Unauthorized: Admin session expired" };
  }

  const rawData = {
    title: formData.get("title"),
    description: formData.get("description"),
    price: formData.get("price"),
    inventoryCount: formData.get("inventoryCount"),
    imageUrl: formData.get("imageUrl"),
  };

  const parsed = CreateProductSchema.safeParse(rawData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  try {
    const { title, description, price, inventoryCount, imageUrl } = parsed.data;

    // Generate unique slug
    let baseSlug = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)+/g, "");

    let uniqueSlug = baseSlug;
    let counter = 1;
    while (await prisma.product.findUnique({ where: { slug: uniqueSlug } })) {
      uniqueSlug = `${baseSlug}-${counter}`;
      counter++;
    }

    const priceInCents = price;

    const product = await stockTransaction(async tx => {
      if (!await authorizeStaffMutation(tx, admin, "products.write", "inventory.write")) return null;
      const currency = await catalogCurrency(tx);
      if (formData.get("currency") !== currency) return { error: "Store currency changed. Reload before entering the price." };
      if (!supportedCatalogPrice(priceInCents, currency)) return { error: "Price exceeds the catalog limit for this currency." };
      const listing = await tx.product.create({ data: { title, slug: uniqueSlug, description, currency,
        priceInCents, inventoryCount, imageUrl, isActive: true } });
      await recordInventory(tx, { productId: listing.id, type: "INITIAL", availableDelta: inventoryCount,
        reservedDelta: 0, actorId: admin.userId, reason: "New merchant listing" });
      return listing;
    });
    if (!product) return { error: "Unauthorized" };
    if ("error" in product) return { error: product.error };

    await logAuditEvent({
      userId: admin.userId,
      userEmail: admin.email,
      action: "PRODUCT_CREATED",
      targetId: product.id,
      details: { title, priceInCents, inventoryCount },
    });

    revalidatePath("/admin/products");
    revalidatePath("/admin");
    revalidatePath("/");
    return { success: true, product };
  } catch (error: any) {
    logger.error("Failed to create product", {}, error);
    return { error: "Database error: Could not create product" };
  }
}

/**
 * Update Product Details (Price, Inventory, Active status)
 */
export async function updateProductDetails(_previousState: unknown, formData: FormData) {
  const admin = await getCurrentAdmin("products.write");
  if (!admin) return { error: "Unauthorized" };
  const parsed = UpdateProductSchema.omit({ inventoryCount: true, isActive: true }).safeParse({
    id: formData.get("id"), title: formData.get("title"), description: formData.get("description"),
    price: formData.get("price"), imageUrl: formData.get("imageUrl"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { id, title, description, price, imageUrl } = parsed.data;
  const currency = currencyOf(formData.get("currency"));
  const original = formData.get("expectedPrice");
  const revision = formData.get("revision");
  const stale = { error: "The listing price or currency changed. Reload this product before saving." };
  if (!currency || typeof original !== "string" || !/^\d{1,10}$/.test(original) ||
      typeof revision !== "string" || !Number.isFinite(Date.parse(revision))) return stale;
  if (!supportedCatalogPrice(price, currency)) return { error: "Price exceeds the catalog limit for this currency." };
  try {
    const product = await stockTransaction(async tx => {
      if (!await authorizeStaffMutation(tx, admin, "products.write")) return null;
      const where = { id, currency, priceInCents: Number(original), updatedAt: new Date(revision) };
      const existing = await tx.product.findFirst({ where, select: { imageUrl: true, slug: true } });
      if (!existing) return stale;
      if (!existing || (imageUrl !== existing.imageUrl && !isTrustedCatalogImage(imageUrl))) return null;
      const changed = await tx.product.updateMany({ where, data: { title, description, priceInCents: price, imageUrl } });
      if (!changed.count) return stale;
      await tx.auditLog.create({ data: { userId: admin.userId, action: "PRODUCT_UPDATED", targetId: id } });
      return existing;
    });
    if (product && "error" in product) return product;
    if (!product) return { error: "Check the product and use a local image path or an images.unsplash.com URL." };
    revalidatePath("/admin/products");
    revalidatePath(`/products/${product.slug}`);
    revalidatePath("/");
    return { success: true };
  } catch {
    return { error: "Failed to update product." };
  }
}

/**
 * Toggle Product Active/Archived Status
 */
export async function toggleProductActive(productId: string) {
  const admin = await getCurrentAdmin("products.write");
  if (!admin) {
    return { error: "Unauthorized" };
  }

  try {
    const updated = await stockTransaction(async tx => {
      if (!await authorizeStaffMutation(tx, admin, "products.write")) return null;
      const product = await tx.product.findUnique({ where: { id: productId } });
      if (!product) return null;
      if (!product.isActive && (product.currency !== await catalogCurrency(tx) ||
          !supportedCatalogPrice(product.priceInCents, product.currency))) {
        return { error: "This archived listing cannot be activated in the current storefront currency. Create an explicitly priced listing." };
      }
      const changed = await tx.product.update({ where: { id: productId }, data: { isActive: !product.isActive } });
      await tx.auditLog.create({ data: { userId: admin.userId,
        action: changed.isActive ? "PRODUCT_RESTORED" : "PRODUCT_ARCHIVED", targetId: productId } });
      return changed;
    });
    if (!updated) return { error: "Product or staff session unavailable" };
    if ("error" in updated) return { error: updated.error };

    revalidatePath("/admin/products");
    revalidatePath("/");
    return { success: true, isActive: updated.isActive };
  } catch (error: any) {
    logger.error("Failed to toggle product status", { productId }, error);
    return { error: "Failed to change product status" };
  }
}

/**
 * Delete Product (Only if not linked to historical orders)
 */
export async function deleteProduct(productId: string) {
  const admin = await getCurrentAdmin("products.write");
  if (!admin) {
    return { error: "Unauthorized" };
  }

  try {
    const refusal = await stockTransaction(async tx => {
      if (!await authorizeStaffMutation(tx, admin, "products.write")) return "Unauthorized";
      const orderCount = await tx.orderItem.count({ where: { productId } });
      if (orderCount > 0) {
        return `Cannot permanently delete: Product is part of ${orderCount} order(s). Archive the product instead.`;
      }

      if (await tx.inventoryMovement.count({ where: { productId } }) || await tx.stockReservation.count({ where: { productId } })) {
        return "This product has reservation history. Archive the product instead.";
      }
      await tx.product.delete({ where: { id: productId } });
      await tx.auditLog.create({ data: { userId: admin.userId, action: "PRODUCT_DELETED", targetId: productId } });
      return null;
    });
    if (refusal) return { error: refusal };
    revalidatePath("/admin/products");
    revalidatePath("/");
    return { success: true };
  } catch (error: any) {
    logger.error("Failed to delete product", { productId }, error);
    return { error: "Failed to delete product" };
  }
}

export async function runReservationCleanup() {
  const admin = await getCurrentAdmin("inventory.write");
  if (!admin) throw new Error("Unauthorized");
  if (process.env.SHOP_DISABLE_PAYMENTS === "1") redirect("/admin/orders?recovery=offline");
  const results = await cleanExpiredReservations(staffMutationGuard(admin, "inventory.write"));
  await logAuditEvent({ userId: admin.userId, action: "STOCK_RESERVATION_CLEANUP", details: { results } });
  revalidatePath("/admin/orders");
  revalidatePath("/admin/products");
}

export async function recoverExpiredReservation(form: FormData) {
  const admin = await getCurrentAdmin("reconciliation.write");
  if (!admin) throw new Error("Unauthorized");
  if (process.env.SHOP_DISABLE_PAYMENTS === "1") redirect("/admin/orders?recovery=offline");
  const attemptId = form.get("attemptId");
  const intentId = form.get("intentId");
  if (typeof attemptId !== "string" || !/^[a-f0-9]{64}$/.test(attemptId) ||
      typeof intentId !== "string" || !/^pi_[A-Za-z0-9_]{1,120}$/.test(intentId)) {
    redirect("/admin/orders?recovery=invalid");
  }
  try {
    const guard = await prepareFreshGuard(admin, "reconciliation.write", "RESERVATION_INTENT_LINK",
      `${attemptId}:${intentId}`, form);
    await attachExpiredCheckoutIntent(attemptId, intentId, guard);
  } catch {
    redirect("/admin/orders?recovery=failed");
  }
  await logAuditEvent({ userId: admin.userId, action: "STOCK_RESERVATION_INTENT_LINKED", targetId: attemptId });
  revalidatePath("/admin/orders");
  redirect("/admin/orders?recovery=verified");
}

export async function updateInventoryOnHand(form: FormData) {
  const admin = await getCurrentAdmin("inventory.write");
  if (!admin) throw new Error("Unauthorized");
  const id = form.get("productId");
  const raw = form.get("onHand");
  if (typeof id !== "string" || typeof raw !== "string" || !/^\d{1,10}$/.test(raw) || Number(raw) > 2147483647) {
    redirect("/admin/products?stock=invalid");
  }
  const expected = form.get("expected");
  const reason = form.get("reason");
  if (typeof expected !== "string" || !/^\d{1,10}$/.test(expected) ||
      !(await updateOnHandStock(id, Number(raw), admin.userId, typeof reason === "string" && reason.trim() ? reason.trim() : "Merchant count", staffMutationGuard(admin, "inventory.write"), Number(expected)))) {
    redirect("/admin/products?stock=conflict");
  }
  revalidatePath("/admin/products");
  revalidatePath("/");
  redirect("/admin/products?stock=updated");
}
