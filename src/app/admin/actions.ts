"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { setAdminSessionCookie, clearAdminSessionCookie, getCurrentAdmin } from "@/lib/auth";
import { logAuditEvent } from "@/lib/audit";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rateLimit";
import { CreateProductSchema, UpdateProductSchema } from "@/lib/validation";
import { FulfillmentStatus, PaymentStatus } from "@/types/enums";

/**
 * Enterprise Admin Login Server Action
 * Supports email + password verification with bcrypt, fallback secret passphrase, and rate limiting
 */
export async function loginAdmin(prevState: any, formData: FormData) {
  const email = (formData.get("email") as string)?.trim() || "admin@shop.internal";
  const password = formData.get("passcode") as string;
  const redirectTarget = (formData.get("from") as string) || "/admin";

  // 1. Rate Limit Login Attempts
  const rateCheck = checkRateLimit(`login_${email}`, { limit: 5, windowMs: 60 * 1000 });
  if (!rateCheck.success) {
    logger.warn("Admin login rate limit exceeded", { email });
    return { error: `Too many login attempts. Please wait ${rateCheck.reset} seconds.` };
  }

  if (!password) {
    return { error: "Password is required" };
  }

  try {
    // 2. Query admin user from database
    const user = await prisma.user.findFirst({
      where: {
        OR: [{ email }, { role: "ADMIN" }],
      },
    });

    let isValid = false;
    let authenticatedUser = user;

    if (user && (await bcrypt.compare(password, user.passwordHash))) {
      isValid = true;
    } else if (
      process.env.ADMIN_SECRET &&
      process.env.ADMIN_SECRET.length >= 8 &&
      password === process.env.ADMIN_SECRET
    ) {
      // Fallback emergency passphrase for initial bootstrapping (only if explicitly configured with >= 8 chars)
      isValid = true;
      if (!authenticatedUser) {
        authenticatedUser = await prisma.user.findFirst({ where: { role: "ADMIN" } });
      }
    }

    if (!isValid || !authenticatedUser) {
      logger.warn("Failed admin login attempt", { email });
      await logAuditEvent({
        userEmail: email,
        action: "ADMIN_LOGIN_FAILED",
        details: { reason: "Invalid credentials" },
      });
      return { error: "Invalid email or administrative password." };
    }

    // 3. Issue cryptographically signed JWT session cookie
    const { signAdminToken } = await import("@/lib/auth");
    const token = await signAdminToken({
      userId: authenticatedUser.id,
      email: authenticatedUser.email,
      role: authenticatedUser.role,
      name: authenticatedUser.name,
    });

    await setAdminSessionCookie(token);

    logger.info("Admin successfully logged in", { email: authenticatedUser.email });
    await logAuditEvent({
      userId: authenticatedUser.id,
      userEmail: authenticatedUser.email,
      action: "ADMIN_LOGIN_SUCCESS",
    });
  } catch (error: any) {
    logger.error("Admin login system error", {}, error);
    return { error: "An unexpected error occurred during login." };
  }

  redirect(redirectTarget);
}

/**
 * Enterprise Admin Logout Action
 */
export async function logoutAdmin() {
  const currentAdmin = await getCurrentAdmin();
  if (currentAdmin) {
    await logAuditEvent({
      userId: currentAdmin.userId,
      userEmail: currentAdmin.email,
      action: "ADMIN_LOGOUT",
    });
    logger.info("Admin logged out", { email: currentAdmin.email });
  }

  await clearAdminSessionCookie();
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

    const updated = await prisma.order.update({
      where: { id: orderId },
      data: {
        fulfillmentStatus: newStatus,
      },
    });

    await logAuditEvent({
      userId: admin.userId,
      userEmail: admin.email,
      action: "ORDER_FULFILLMENT_UPDATED",
      targetId: orderId,
      details: { previousStatus: order.fulfillmentStatus, newStatus },
    });

    revalidatePath("/admin/orders");
    revalidatePath("/admin");
    return { success: true, status: updated.fulfillmentStatus };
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

    const priceInCents = Math.round(price * 100);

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
    const priceInCents = Math.round(price * 100);

    const updated = await prisma.product.update({
      where: { id: productId },
      data: {
        title,
        description,
        priceInCents,
        inventoryCount,
        imageUrl,
        isActive,
      },
    });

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
