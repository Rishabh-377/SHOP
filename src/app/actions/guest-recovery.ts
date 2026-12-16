"use server";

import { createHash, randomBytes } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { grantGuestOrderAccess, hasGuestAccess } from "@/lib/order-access";
import { guestOrderScope, paymentReference } from "@/lib/order-reference";
import { stockTransaction } from "@/lib/stock-transaction";
import { takeLimit, trustedClient } from "@/lib/shared-rate-limit";

type RecoveryState = { message?: string; code?: string } | null;
const refused = { message: "Unable to recover access. Check that the code is current and belongs to this order." };
const hash = (code: string) => createHash("sha256").update(code).digest("hex");
const validOrder = (value: unknown): value is string => typeof value === "string" && paymentReference.test(value);

export async function issueGuestRecovery(_state: RecoveryState, form: FormData): Promise<RecoveryState> {
  const reference = form.get("reference");
  if (!validOrder(reference) || !await hasGuestAccess(reference) ||
      !await takeLimit("guest-recovery-issue", reference, 4, 300)) return refused;
  const code = randomBytes(32).toString("base64url");
  try {
    return await stockTransaction(async (tx) => {
      const order = await tx.order.findFirst({ where: guestOrderScope(reference), select: { id: true } });
      if (!order) return refused;
      const expiresAt = new Date(Date.now() + 15 * 60_000);
      const digest = hash(code);
      await tx.guestRecoveryToken.upsert({ where: { orderId: order.id }, create: { orderId: order.id, digest, expiresAt },
        update: { digest, expiresAt } });
      return { code };
    }, true);
  } catch { return refused; }
}

export async function redeemGuestRecovery(_state: RecoveryState, form: FormData): Promise<RecoveryState> {
  const reference = form.get("reference");
  const code = form.get("code");
  if (!validOrder(reference) || typeof code !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(code) ||
      !await takeLimit("guest-recovery-origin", trustedClient(await headers()), 40, 300) ||
      !await takeLimit("guest-recovery-order", reference, 6, 300)) return refused;
  let approved = false;
  try {
    approved = await stockTransaction(async (tx) => {
      const order = await tx.order.findFirst({ where: guestOrderScope(reference), select: { id: true } });
      if (!order) return false;
      return (await tx.guestRecoveryToken.deleteMany({ where: { orderId: order.id, digest: hash(code),
        expiresAt: { gt: new Date() } } })).count === 1;
    });
    if (approved) await grantGuestOrderAccess(reference);
  } catch { return refused; }
  if (!approved) return refused;
  redirect(`/orders/${reference}`);
}
