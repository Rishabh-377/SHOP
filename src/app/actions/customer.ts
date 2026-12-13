"use server";

import { indianAddress } from "@/lib/indian-address";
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
import { headers } from "next/headers";
import { takeLimit, trustedClient } from "@/lib/shared-rate-limit";
import { logAuditEvent } from "@/lib/audit";
import { after } from "next/server";
import { customerEmail, customerPassword, findCustomerByEmail, issueCustomerToken } from "@/lib/customer-identity";
import { logger } from "@/lib/logger";
import { stockTransaction } from "@/lib/stock-transaction";

const emailField = customerEmail;
const bcryptInput = (password: string) => !bcrypt.truncates(password);
const unknownCustomerHash = bcrypt.hash("unused customer timing fixture", 12);
const invalidLogin = { error: "Invalid email or password." };
const registrationMessage = { message: "If this address can receive a verification email, check your inbox. You can also sign in to an existing account." };

const RegisterSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters").max(100),
  email: emailField,
  password: customerPassword,
  phone: z.string().trim().max(40).optional(),
});

const LoginSchema = z.object({
  email: emailField,
  password: z.string().min(1).refine(bcryptInput),
  from: z.string().optional(),
});

const AddressSchema = z.object({
  name: z.string().trim().min(2, "Full name is required").max(100),
  street: z.string().trim().min(5, "Street address is required").max(200),
  city: z.string().trim().min(2, "City is required").max(80),
  state: z.string().trim().min(2, "State is required").max(80),
  postalCode: z.string().trim().regex(/^\d{5}(?:-\d{4})?$/, "Enter a valid US ZIP code"),
  country: z.literal("US").default("US"),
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

  if (!await takeLimit("register-origin", trustedClient(await headers()), 60, 60) ||
      !await takeLimit("register-account", email, 5, 60)) return registrationMessage;

  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const user = await prisma.user.create({ data: { name, email, phone, passwordHash, role: "CUSTOMER" } });
    after(async () => {
      try {
        await issueCustomerToken(user.id, "VERIFY");
      } catch {
        logger.warn("customer_verification_request_failed");
      }
    });
  } catch {
    // An existing mailbox and a delivery failure have the same public response.
  }

  return registrationMessage;
}

export async function loginCustomer(prevState: any, formData: FormData) {
  const rawData = {
    email: formData.get("email"),
    password: formData.get("password"),
    from: formData.get("from") || "/account",
  };

  const parsed = LoginSchema.safeParse(rawData);
  if (!parsed.success) {
    return invalidLogin;
  }

  const { email, password, from } = parsed.data;

  if (!await takeLimit("customer-login-origin", trustedClient(await headers()), 120, 60) ||
      !await takeLimit("customer-login-account", email, 5, 60)) {
    return invalidLogin;
  }

  try {
    const user = await findCustomerByEmail(email);
    const passwordMatches = await bcrypt.compare(password, user?.passwordHash ?? await unknownCustomerHash);
    if (!user || user.role !== "CUSTOMER" || !passwordMatches) return invalidLogin;

    const token = await signUserToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
      version: user.updatedAt.getTime(),
    });

    await setCustomerSessionCookie(token);
  } catch {
    return invalidLogin;
  }

  redirect(getLoginRedirect(from, "customer"));
}

export async function logoutCustomer() {
  try {
    const customer = await getCurrentCustomer();
    if (customer?.version !== undefined) {
      const result = await prisma.user.updateMany({
        where: { id: customer.userId, role: "CUSTOMER", updatedAt: new Date(customer.version) },
        data: { updatedAt: new Date(Math.max(Date.now(), customer.version + 1)) },
      });
      if (result.count === 1) await logAuditEvent({ userId: customer.userId, action: "CUSTOMER_SESSIONS_REVOKED" });
    }
  } catch {
    logger.error("Customer session revocation failed");
  } finally {
    await clearCustomerSessionCookie();
  }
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
    phone: formData.get("phone"), locality: formData.get("locality"), landmark: formData.get("landmark") ?? "",
    isDefault: formData.get("isDefault") === "true",
  };

  const parsed = (rawData.country === "IN" ? indianAddress.extend({ isDefault: z.boolean() }) : AddressSchema).safeParse(rawData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  try {
    const addressId = formData.get("addressId");
    if (addressId !== null && (typeof addressId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(addressId))) {
      return { error: "Address unavailable." };
    }
    await stockTransaction(async (tx) => {
      if (addressId && !await tx.address.findFirst({ where: { id: addressId, userId: customer.userId, country: parsed.data.country } })) {
        throw new Error("Address unavailable");
      }
      if (parsed.data.isDefault) {
        await tx.address.updateMany({ where: { userId: customer.userId, country: parsed.data.country }, data: { isDefault: false } });
      }
      if (addressId) {
        const saved = await tx.address.updateMany({ where: { id: addressId, userId: customer.userId }, data: parsed.data });
        if (saved.count !== 1) throw new Error("Address unavailable");
      } else {
        await tx.address.create({ data: { userId: customer.userId, ...parsed.data } });
      }
    });

    revalidatePath("/account/addresses");
    revalidatePath("/account");
    return { success: true };
  } catch {
    logger.error("Failed to add address");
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


export async function getSavedShippingAddresses(country: "US" | "IN" = "US") {
  if (country !== "US" && country !== "IN") return [];
  const customer = await getCurrentCustomer();
  if (!customer) return [];
  return prisma.address.findMany({
    where: { userId: customer.userId, country }, take: 100,
    select: { id: true, name: true, street: true, city: true, state: true, postalCode: true },
    orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
  });
}
