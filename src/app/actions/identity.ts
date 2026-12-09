"use server";

import { headers } from "next/headers";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { getCurrentCustomer, setCustomerSessionCookie, signUserToken } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { stockTransaction } from "@/lib/stock-transaction";
import { takeLimit, trustedClient } from "@/lib/shared-rate-limit";
import { customerEmail, customerPassword, findCustomerByEmail, issueCustomerToken, redeemCustomerToken } from "@/lib/customer-identity";
import { sendIdentityMail } from "@/lib/identity-mail";
import { logAuditEvent } from "@/lib/audit";

export type IdentityResult = { message?: string; error?: string } | null;
const neutral = { message: "If this request can be completed, check your inbox for the next step." };
const refused = { error: "Unable to complete this request. Check the details and try again later." };

async function requestMail(form: FormData, purpose: "VERIFY" | "RESET"): Promise<IdentityResult> {
  const email = customerEmail.safeParse(form.get("email"));
  if (!email.success) return neutral;
  const origin = trustedClient(await headers());
  if (!await takeLimit(`${purpose}-origin`, origin, 30, 300) ||
      !await takeLimit(`${purpose}-account`, email.data, 3, 900)) return neutral;
  after(async () => {
    try {
      const customer = await findCustomerByEmail(email.data);
      if (customer) await issueCustomerToken(customer.id, purpose);
    } catch {
      // Keep duplicate, unavailable and ineligible requests indistinguishable.
    }
  });
  return neutral;
}

export async function requestVerification(_state: IdentityResult, form: FormData) {
  return requestMail(form, "VERIFY");
}

export async function requestPasswordReset(_state: IdentityResult, form: FormData) {
  return requestMail(form, "RESET");
}

async function redeem(form: FormData, mode: "verification" | "reset"): Promise<IdentityResult> {
  const token = form.get("token");
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token) ||
      !await takeLimit(`redeem-${mode}`, trustedClient(await headers()), 60, 300) ||
      !await takeLimit(`redeem-token-${mode}`, token, 8, 300)) return refused;
  const candidate = form.get("password");
  if (mode === "reset" && !customerPassword.safeParse(candidate).success) {
    return { error: "Use at least 12 characters and at most 72 UTF-8 bytes." };
  }
  try {
    if (await redeemCustomerToken(token, mode, typeof candidate === "string" ? candidate : undefined)) {
      return { message: "Request completed. Sign in again to continue." };
    }
  } catch {
    // Do not expose token state, database errors or a conflicting target mailbox.
  }
  return { error: "This link could not be used. Request a new link and try again." };
}

export async function verifyMailbox(_state: IdentityResult, form: FormData) { return redeem(form, "verification"); }
export async function resetPassword(_state: IdentityResult, form: FormData) { return redeem(form, "reset"); }

async function authenticateCurrent(form: FormData, purpose: string) {
  const session = await getCurrentCustomer();
  const password = form.get("currentPassword");
  if (!session || typeof password !== "string" || !password || bcrypt.truncates(password) ||
      !await takeLimit(purpose, session.userId, 5, 300)) return null;
  const user = await prisma.user.findFirst({ where: { id: session.userId, role: "CUSTOMER" } });
  if (!user || user.updatedAt.getTime() !== session.version ||
      !await bcrypt.compare(password, user.passwordHash)) return null;
  return user;
}

export async function updateCustomerProfile(_state: IdentityResult, form: FormData): Promise<IdentityResult> {
  const session = await getCurrentCustomer();
  const name = form.get("name");
  const phone = form.get("phone");
  if (!session || typeof name !== "string" || typeof phone !== "string" || name.trim().length < 2 ||
      name.trim().length > 100 || phone.trim().length > 40) return refused;
  try {
    const updatedAt = new Date(Math.max(Date.now(), (session.version ?? 0) + 1));
    const changed = await prisma.user.updateMany({ where: { id: session.userId, role: "CUSTOMER",
      updatedAt: new Date(session.version ?? 0) }, data: { name: name.trim(), phone: phone.trim() || null, updatedAt } });
    if (changed.count !== 1) return refused;
    await setCustomerSessionCookie(await signUserToken({ ...session, name: name.trim(), version: updatedAt.getTime() }));
    revalidatePath("/account");
    return { message: "Profile saved." };
  } catch {
    return refused;
  }
}

export async function requestEmailChange(_state: IdentityResult, form: FormData): Promise<IdentityResult> {
  const target = customerEmail.safeParse(form.get("email"));
  if (!target.success) return { error: "Enter a valid email address." };
  try {
    const customer = await authenticateCurrent(form, "change-email");
    if (!customer?.emailVerifiedAt) return refused;
    await issueCustomerToken(customer.id, "CHANGE_EMAIL", target.data, customer.updatedAt.getTime());
  } catch {
    return neutral;
  }
  return neutral;
}

export async function changeCustomerPassword(_state: IdentityResult, form: FormData): Promise<IdentityResult> {
  const next = customerPassword.safeParse(form.get("password"));
  if (!next.success) return { error: "Use at least 12 characters and at most 72 UTF-8 bytes." };
  try {
    const customer = await authenticateCurrent(form, "change-password");
    if (!customer) return refused;
    const passwordHash = await bcrypt.hash(next.data, 12);
    const changed = await stockTransaction(async (tx) => {
      const result = await tx.user.updateMany({
        where: { id: customer.id, role: "CUSTOMER", updatedAt: customer.updatedAt },
        data: { passwordHash, updatedAt: new Date(Math.max(Date.now(), customer.updatedAt.getTime() + 1)) },
      });
      if (result.count !== 1) return false;
      await tx.identityToken.deleteMany({ where: { userId: customer.id } });
      return true;
    });
    if (!changed) return refused;
    await sendIdentityMail(customer.email, "Your SHOP password changed", "If you did not make this change, contact the store operator.");
    await logAuditEvent({ userId: customer.id, action: "CUSTOMER_PASSWORD_CHANGED" });
    return { message: "Password changed. Sign in again on each device." };
  } catch {
    return refused;
  }
}
