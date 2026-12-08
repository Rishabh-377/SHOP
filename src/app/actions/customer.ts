"use server";

import { redirect } from "next/navigation";
import { getLoginRedirect } from "@/lib/login-redirect";
import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  setCustomerSessionCookie,
  clearCustomerSessionCookie,
  getCurrentCustomer,
  signUserToken,
} from "@/lib/auth";
import { checkRateLimit } from "@/lib/rateLimit";
import { logger } from "@/lib/logger";

const RegisterSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters").max(100),
  email: z.string().email("Please enter a valid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  phone: z.string().optional(),
});

const LoginSchema = z.object({
  email: z.string().email("Please enter a valid email address"),
  password: z.string().min(1, "Password is required"),
  from: z.string().optional(),
});

const AddressSchema = z.object({
  name: z.string().min(2, "Full name is required"),
  street: z.string().min(5, "Street address is required"),
  city: z.string().min(2, "City is required"),
  state: z.string().min(2, "State is required"),
  postalCode: z.string().min(3, "ZIP/Postal code is required"),
  country: z.string().default("US"),
  isDefault: z.boolean().default(false),
});

export async function registerCustomer(prevState: any, formData: FormData) {
  const rawData = {
    name: formData.get("name"),
    email: formData.get("email"),
    password: formData.get("password"),
    phone: formData.get("phone") || undefined,
  };

  const parsed = RegisterSchema.safeParse(rawData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const { name, email, password, phone } = parsed.data;

  // Rate limit registration attempts
  const rate = checkRateLimit(`register_${email}`, { limit: 5, windowMs: 60 * 1000 });
  if (!rate.success) {
    return { error: `Too many attempts. Please wait ${rate.reset} seconds.` };
  }

  try {
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return { error: "An account with this email already exists." };
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await prisma.user.create({
      data: {
        name,
        email,
        phone,
        passwordHash,
        role: "CUSTOMER",
      },
    });

    const token = await signUserToken({
      userId: user.id,
      email: user.email,
      role: "CUSTOMER",
      name: user.name,
    });

    await setCustomerSessionCookie(token);
    logger.info("Customer registered", { email: user.email });
  } catch (error: any) {
    logger.error("Registration error", {}, error);
    return { error: "Failed to create account. Please try again." };
  }

  redirect("/account");
}

export async function loginCustomer(prevState: any, formData: FormData) {
  const rawData = {
    email: formData.get("email"),
    password: formData.get("password"),
    from: formData.get("from") || "/account",
  };

  const parsed = LoginSchema.safeParse(rawData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const { email, password, from } = parsed.data;

  const rate = checkRateLimit(`customer_login_${email}`, { limit: 5, windowMs: 60 * 1000 });
  if (!rate.success) {
    return { error: `Too many login attempts. Please wait ${rate.reset} seconds.` };
  }

  try {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || user.role !== "CUSTOMER" || !(await bcrypt.compare(password, user.passwordHash))) {
      return { error: "Invalid email or password." };
    }

    const token = await signUserToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
    });

    await setCustomerSessionCookie(token);
    logger.info("Customer logged in", { email: user.email });
  } catch (error: any) {
    logger.error("Login error", {}, error);
    return { error: "An unexpected error occurred during login." };
  }

  redirect(getLoginRedirect(from, "customer"));
}

export async function logoutCustomer() {
  await clearCustomerSessionCookie();
  redirect("/login");
}

export async function addCustomerAddress(prevState: any, formData: FormData) {
  const customer = await getCurrentCustomer();
  if (!customer) return { error: "Unauthorized" };

  const rawData = {
    name: formData.get("name"),
    street: formData.get("street"),
    city: formData.get("city"),
    state: formData.get("state"),
    postalCode: formData.get("postalCode"),
    country: formData.get("country") || "US",
    isDefault: formData.get("isDefault") === "true",
  };

  const parsed = AddressSchema.safeParse(rawData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  try {
    if (parsed.data.isDefault) {
      await prisma.address.updateMany({
        where: { userId: customer.userId },
        data: { isDefault: false },
      });
    }

    await prisma.address.create({
      data: {
        userId: customer.userId,
        ...parsed.data,
      },
    });

    revalidatePath("/account/addresses");
    revalidatePath("/account");
    return { success: true };
  } catch (error: any) {
    logger.error("Failed to add address", {}, error);
    return { error: "Failed to save address." };
  }
}

export async function deleteCustomerAddress(addressId: string) {
  const customer = await getCurrentCustomer();
  if (!customer) return { error: "Unauthorized" };

  try {
    await prisma.address.delete({
      where: { id: addressId, userId: customer.userId },
    });
    revalidatePath("/account/addresses");
    return { success: true };
  } catch (error: any) {
    return { error: "Failed to remove address." };
  }
}
