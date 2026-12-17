import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "./prisma";
import { stockTransaction } from "./stock-transaction";
import { identityLink, sendIdentityMail } from "./identity-mail";
import { publishedStorefront } from "./storefront-brand";
import { logAuditEvent } from "./audit";

export const customerEmail = z.string().trim().toLowerCase().max(254).pipe(z.email());
export const customerPassword = z.string().min(12).refine((value) => !bcrypt.truncates(value), "Use at most 72 UTF-8 bytes.");
const digestToken = (token: string) => createHash("sha256").update(token).digest("hex");
const purposes = ["VERIFY", "RESET", "CHANGE_EMAIL"] as const;
type Purpose = typeof purposes[number];
const titles = {
  VERIFY: "Verify your SHOP email",
  RESET: "Reset your SHOP password",
  CHANGE_EMAIL: "Confirm your new SHOP email",
};

async function brandMailText(template: string) {
  // The configured sender and trusted token origin are established by identity-mail.
  const name = (await publishedStorefront()).name.replace(/[\r\n]+/g, " ");
  return template.replace("SHOP", () => name);
}

function lifetime(purpose: Purpose) {
  const value = Number(purpose === "RESET" ? process.env.SHOP_RESET_MINUTES : process.env.SHOP_VERIFY_MINUTES);
  const fallback = purpose === "RESET" ? 30 : 1440;
  return Number.isInteger(value) && value > 0 && value <= fallback ? value : fallback;
}

export async function findCustomerByEmail(email: string) {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM users WHERE lower(email) = ${email} AND role = 'CUSTOMER' LIMIT 1`;
  return rows[0] ? prisma.user.findUnique({ where: { id: rows[0].id } }) : null;
}

export async function issueCustomerToken(userId: string, purpose: Purpose, target?: string, expectedVersion?: number) {
  const token = randomBytes(32).toString("base64url");
  const route = purpose === "RESET" ? "/reset-password" : "/verify-email";
  const link = identityLink(route, token);
  const now = new Date();
  const recipient = await stockTransaction(async (tx) => {
    const user = await tx.user.findFirst({ where: { id: userId, role: "CUSTOMER" },
      select: { email: true, emailVerifiedAt: true, updatedAt: true } });
    if (!user || (purpose === "VERIFY" && user.emailVerifiedAt) ||
        (purpose === "CHANGE_EMAIL" && (!user.emailVerifiedAt || !target ||
          user.updatedAt.getTime() !== expectedVersion || target === user.email.toLowerCase()))) return null;
    const previous = await tx.identityToken.findUnique({ where: { userId_purpose: { userId, purpose } } });
    if (previous && previous.issuedAt.getTime() > now.getTime() - 60_000) return null;
    if (previous) await tx.identityToken.deleteMany({ where: { digest: previous.digest } });
    const recipient = target ?? user.email;
    await tx.identityToken.create({ data: {
      digest: digestToken(token), purpose, userId, target: recipient,
      issuedAt: now, expiresAt: new Date(now.getTime() + lifetime(purpose) * 60_000),
    } });
    return recipient;
  }, true);
  if (recipient) {
    const subject = await brandMailText(titles[purpose]);
    await sendIdentityMail(recipient, subject, `${subject}\n\n${link}\n\nIf you did not request this, ignore this message.`);
  }
}

export async function redeemCustomerToken(token: string, mode: "verification" | "reset", password?: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return false;
  const candidate = customerPassword.safeParse(password);
  if (mode === "reset" && !candidate.success) return false;
  const digest = digestToken(token);
  const allowed = mode === "reset" ? ["RESET"] : ["VERIFY", "CHANGE_EMAIL"];
  const where = { digest, purpose: { in: allowed }, expiresAt: { gt: new Date() } };
  if (!(await prisma.identityToken.findFirst({ where, select: { digest: true } }))) return false;
  const hash = mode === "reset" && candidate.success ? await bcrypt.hash(candidate.data, 12) : undefined;

  const notification = await stockTransaction(async (tx) => {
    const entry = await tx.identityToken.findFirst({ where: { ...where, expiresAt: { gt: new Date() } } });
    if (!entry) return null;
    const user = await tx.user.findFirst({ where: { id: entry.userId, role: "CUSTOMER" } });
    if (!user || !entry.target || (entry.purpose !== "CHANGE_EMAIL" && entry.target !== user.email)) return null;
    const removed = await tx.identityToken.deleteMany({ where: { digest, expiresAt: { gt: new Date() } } });
    if (removed.count !== 1) return null;
    const version = new Date(Math.max(Date.now(), user.updatedAt.getTime() + 1));
    if (entry.purpose === "RESET") {
      if (!hash) return null;
      await tx.user.update({ where: { id: user.id }, data: { passwordHash: hash, updatedAt: version } });
      await tx.identityToken.deleteMany({ where: { userId: user.id } });
      return { userId: user.id, action: "CUSTOMER_PASSWORD_RESET", email: user.email, subject: "Your SHOP password changed" };
    }
    if (entry.purpose === "VERIFY") {
      await tx.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date(), updatedAt: version } });
      return { userId: user.id, action: "CUSTOMER_EMAIL_VERIFIED", email: user.email, subject: null };
    }
    if (!user.emailVerifiedAt) return null;
    await tx.user.update({ where: { id: user.id }, data: { email: entry.target, emailVerifiedAt: new Date(), updatedAt: version } });
    await tx.identityToken.deleteMany({ where: { userId: user.id } });
    return { userId: user.id, action: "CUSTOMER_EMAIL_CHANGED", email: user.email, subject: "Your SHOP email changed" };
  });
  if (notification) await logAuditEvent({ userId: notification.userId, action: notification.action });
  if (notification?.subject) await sendIdentityMail(notification.email, await brandMailText(notification.subject),
    await brandMailText("A security change was made to your SHOP account. If you did not request it, contact the store operator."));
  return !!notification;
}
