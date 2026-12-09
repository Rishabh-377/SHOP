"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { setAdminSessionCookie, clearAdminSessionCookie, getCurrentAdmin } from "@/lib/auth";
import { updateOnHandStock } from "@/lib/admin-stock";
import { signAdminToken } from "@/lib/admin-session";
import { getLoginRedirect } from "@/lib/login-redirect";
import { logAuditEvent } from "@/lib/audit";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rateLimit";
import { AdminLoginSchema, CreateProductSchema, UpdateProductSchema } from "@/lib/validation";
import { attachExpiredCheckoutIntent, cleanExpiredReservations } from "@/lib/reservation-cleanup";
import { FulfillmentStatus, PaymentStatus } from "@/types/enums";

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
  if (!checkRateLimit(`admin_login_${email}`, { limit: 5, windowMs: 60_000 }).success) {
    return invalidAdminCredentials;
  }

  try {
    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, role: true, passwordHash: true },
    });
    const passwordMatches = await bcrypt.compare(password, user?.passwordHash ?? unknownAdminPasswordHash);
    if (!user || user.role !== "ADMIN" || !passwordMatches) {
      await logAuditEvent({ userEmail: email, action: "ADMIN_LOGIN_FAILED" });
      return invalidAdminCredentials;
    }

    const token = await signAdminToken({ userId: user.id, email: user.email, role: user.role });
    await setAdminSessionCookie(token);
    await logAuditEvent({ userId: user.id, userEmail: user.email, action: "ADMIN_LOGIN_SUCCESS" });
  } catch (error) {
    logger.error("Admin login system error", {}, error instanceof Error ? error : undefined);
    return invalidAdminCredentials;
  }

  redirect(getLoginRedirect(formData.get("from"), "admin"));
}

/**
 * Enterprise Admin Logout Action
 */
export async function logoutAdmin() {
  try {
    const currentAdmin = await getCurrentAdmin();
    if (currentAdmin) {
      await logAuditEvent({
        userId: currentAdmin.userId,
        userEmail: currentAdmin.email,
        action: "ADMIN_LOGOUT",
      });
    }
  } catch (error) {
    logger.error("Admin logout audit failed", {}, error instanceof Error ? error : undefined);
  } finally {
    await clearAdminSessionCookie();
  }

  redirect("/admin/login");
}

/**
 * Toggle/Update Order Fulfillment Status with Audit Logging
 */
export async function updateOrderFulfillmentStatus(
  orderId: string,
  newStatus: FulfillmentStatus
) {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return { error: "Unauthorized: Administrator privileges required" };
  }

  try {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
    });

    if (!order) {
      return { error: "Order not found" };
    }

    if (newStatus === order.fulfillmentStatus && Object.values(FulfillmentStatus).includes(newStatus)) {
      return { success: true, status: newStatus };
    }

    const canCancel = (order.fulfillmentStatus === "UNFULFILLED" || order.fulfillmentStatus === "PROCESSING") &&
      (order.paymentStatus === "FAILED" || order.paymentStatus === "REFUNDED");
    const canAdvance = order.paymentStatus === "PAID" && (
      (order.fulfillmentStatus === "UNFULFILLED" && newStatus === "PROCESSING") ||
      (order.fulfillmentStatus === "PROCESSING" && newStatus === "SHIPPED") ||
      (order.fulfillmentStatus === "SHIPPED" && newStatus === "DELIVERED")
    );
    if (!(canAdvance || (canCancel && newStatus === "CANCELLED"))) {
      return { error: "This fulfillment transition is not allowed." };
    }

    const updated = await prisma.order.updateMany({
      where: { id: orderId, fulfillmentStatus: order.fulfillmentStatus, paymentStatus: order.paymentStatus },
      data: { fulfillmentStatus: newStatus },
    });
    if (!updated.count) return { error: "The order changed. Reload and try again." };

    await logAuditEvent({
      userId: admin.userId,
      userEmail: admin.email,
      action: "ORDER_FULFILLMENT_UPDATED",
      targetId: orderId,
      details: { previousStatus: order.fulfillmentStatus, newStatus },
    });

    revalidatePath("/admin/orders");
    revalidatePath("/admin");
    return { success: true, status: newStatus };
  } catch (error: any) {
    logger.error("Failed to update order fulfillment", { orderId }, error);
    return { error: "Failed to update order fulfillment status" };
  }
}

/**
 * Create New Product with Zod Validation & Slug Generation
 */
export async function createProduct(prevState: any, formData: FormData) {
  const admin = await getCurrentAdmin();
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

    const product = await prisma.product.create({
      data: {
        title,
        slug: uniqueSlug,
        description,
        priceInCents,
        inventoryCount,
        imageUrl,
        isActive: true,
      },
    });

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
export async function updateProductDetails(prevState: any, formData: FormData) {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return { error: "Unauthorized" };
  }

  const productId = formData.get("id") as string;
  const rawData = {
    id: productId,
    title: formData.get("title"),
    description: formData.get("description"),
    price: formData.get("price"),
    inventoryCount: formData.get("inventoryCount"),
    imageUrl: formData.get("imageUrl"),
    isActive: formData.get("isActive") === "true",
  };

  const parsed = UpdateProductSchema.safeParse(rawData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  try {
    const { title, description, price, inventoryCount, imageUrl, isActive } = parsed.data;
    const priceInCents = price;

    if (!(await updateOnHandStock(productId, inventoryCount, { title, description, priceInCents, imageUrl, isActive }))) {
      return { error: "Stock changed or the requested total is lower than reserved stock." };
    }
    const updated = await prisma.product.findUnique({ where: { id: productId } });

    await logAuditEvent({
      userId: admin.userId,
      userEmail: admin.email,
      action: "PRODUCT_UPDATED",
      targetId: productId,
      details: { priceInCents, inventoryCount, isActive },
    });

    revalidatePath("/admin/products");
    revalidatePath(`/products/${productId}`);
    revalidatePath("/");
    return { success: true, product: updated };
  } catch (error: any) {
    logger.error("Failed to update product", { productId }, error);
    return { error: "Failed to update product" };
  }
}

/**
 * Toggle Product Active/Archived Status
 */
export async function toggleProductActive(productId: string) {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return { error: "Unauthorized" };
  }

  try {
    const product = await prisma.product.findUnique({ where: { id: productId } });
    if (!product) return { error: "Product not found" };

    const updated = await prisma.product.update({
      where: { id: productId },
      data: { isActive: !product.isActive },
    });

    await logAuditEvent({
      userId: admin.userId,
      userEmail: admin.email,
      action: updated.isActive ? "PRODUCT_RESTORED" : "PRODUCT_ARCHIVED",
      targetId: productId,
    });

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
  const admin = await getCurrentAdmin();
  if (!admin) {
    return { error: "Unauthorized" };
  }

  try {
    const orderCount = await prisma.orderItem.count({ where: { productId } });
    if (orderCount > 0) {
      return {
        error: `Cannot permanently delete: Product is part of ${orderCount} order(s). Archive the product instead.`,
      };
    }

    if (await prisma.stockReservation.count({ where: { productId } })) {
      return { error: "This product has reservation history. Archive the product instead." };
    }
    await prisma.product.delete({ where: { id: productId } });

    await logAuditEvent({
      userId: admin.userId,
      userEmail: admin.email,
      action: "PRODUCT_DELETED",
      targetId: productId,
    });

    revalidatePath("/admin/products");
    revalidatePath("/");
    return { success: true };
  } catch (error: any) {
    logger.error("Failed to delete product", { productId }, error);
    return { error: "Failed to delete product" };
  }
}

export async function runReservationCleanup() {
  const admin = await getCurrentAdmin();
  if (!admin) throw new Error("Unauthorized");
  if (process.env.SHOP_DISABLE_PAYMENTS === "1") redirect("/admin/orders?recovery=offline");
  const results = await cleanExpiredReservations();
  await logAuditEvent({ userId: admin.userId, action: "STOCK_RESERVATION_CLEANUP", details: { results } });
  revalidatePath("/admin/orders");
  revalidatePath("/admin/products");
}

export async function recoverExpiredReservation(form: FormData) {
  const admin = await getCurrentAdmin();
  if (!admin) throw new Error("Unauthorized");
  if (process.env.SHOP_DISABLE_PAYMENTS === "1") redirect("/admin/orders?recovery=offline");
  const attemptId = form.get("attemptId");
  const intentId = form.get("intentId");
  if (typeof attemptId !== "string" || !/^[a-f0-9]{64}$/.test(attemptId) ||
      typeof intentId !== "string" || !/^pi_[A-Za-z0-9_]{1,120}$/.test(intentId)) {
    redirect("/admin/orders?recovery=invalid");
  }
  try {
    await attachExpiredCheckoutIntent(attemptId, intentId);
  } catch {
    redirect("/admin/orders?recovery=failed");
  }
  await logAuditEvent({ userId: admin.userId, action: "STOCK_RESERVATION_INTENT_LINKED", targetId: attemptId });
  revalidatePath("/admin/orders");
  redirect("/admin/orders?recovery=verified");
}

export async function updateInventoryOnHand(form: FormData) {
  const admin = await getCurrentAdmin();
  if (!admin) throw new Error("Unauthorized");
  const id = form.get("productId");
  const raw = form.get("onHand");
  if (typeof id !== "string" || typeof raw !== "string" || !/^\d{1,10}$/.test(raw) || Number(raw) > 2147483647) {
    redirect("/admin/products?stock=invalid");
  }
  if (!(await updateOnHandStock(id, Number(raw)))) redirect("/admin/products?stock=conflict");
  await logAuditEvent({ userId: admin.userId, action: "STOCK_ON_HAND_UPDATED", targetId: id, details: { onHand: Number(raw) } });
  revalidatePath("/admin/products");
  revalidatePath("/");
  redirect("/admin/products?stock=updated");
}
