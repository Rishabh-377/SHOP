"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { razorpayClient, razorpayConfig, razorpayOrderId, razorpayPaymentId } from "@/lib/razorpay";
import { matchesOrder, reconcileRazorpayPayment, sameProvider } from "@/lib/razorpay-checkout";
import { prepareFreshGuard, staffMutationGuard } from "@/lib/staff-security";
import { stockTransaction } from "@/lib/stock-transaction";

export async function verifyProviderOrder(_state: { message?: string; error?: string } | null, form: FormData) {
  const staff = await getCurrentAdmin("reconciliation.write");
  const config = razorpayConfig();
  const input = z.object({ orderId: razorpayOrderId, paymentId: z.union([z.literal(""), razorpayPaymentId]) })
    .safeParse(Object.fromEntries(form));
  const refused = { error: "The provider evidence, checkout association or fresh authentication could not be verified." };
  if (!staff || !config || !input.success) return refused;
  try {
    const { orderId, paymentId } = input.data;
    const guard = await prepareFreshGuard(staff, "reconciliation.write", "RAZORPAY_VERIFY_PROVIDER_ORDER", orderId, form);
    // Consume fresh MFA before calling the provider, then revalidate the staff session at the write boundary.
    const session = staffMutationGuard(staff, "reconciliation.write");
    const authorized = await stockTransaction(async tx => {
      if (!await guard(tx)) return false;
      await tx.auditLog.create({ data: { userId: staff.userId, action: "RAZORPAY_RECHECK_REQUESTED", targetId: orderId } });
      return true;
    }, true);
    if (!authorized) return refused;
    const client = razorpayClient(config);
    const order = await client.order(orderId);
    if (order.id !== orderId || Array.isArray(order.notes) || !/^[a-f0-9]{64}$/.test(order.notes.shop_checkout ?? "")) return refused;
    const attemptId = order.notes.shop_checkout!;
    const entry = await prisma.providerCheckout.findUnique({ where: { attemptId }, include: { attempt: true } });
    if (entry?.provider !== "RAZORPAY" || !sameProvider(config, entry) ||
        !matchesOrder(order, entry, entry.attempt.totalAmount) || entry.state === "READY") return refused;
    if (paymentId) {
      const payment = await client.payment(paymentId);
      if (payment.id !== paymentId || payment.order_id !== order.id) return refused;
      const status = await reconcileRazorpayPayment(config, order, payment, session);
      revalidatePath("/admin/payments");
      return { message: status === "PAID" ? "Verified capture already recorded or recovered." : "Evidence checked. Review the payment and any open exceptions." };
    }
    const linked = await stockTransaction(async tx => {
      if (!await session(tx)) return false;
      const current = await tx.providerCheckout.findUnique({ where: { attemptId }, include: { attempt: true } });
      if (!current || !sameProvider(config, current) || !matchesOrder(order, current, current.attempt.totalAmount)) return false;
      if (current.providerOrderId === order.id) return true;
      const result = await tx.providerCheckout.updateMany({
        where: { attemptId, state: { in: ["CREATING", "EXPIRED"] }, providerOrderId: null },
        data: { providerOrderId: order.id, state: current.state === "EXPIRED" ? "EXPIRED" : "LINKED" },
      });
      return result.count === 1;
    }, true);
    if (!linked) return refused;
    revalidatePath("/admin/payments");
    return { message: "Verified provider order association. Capture still requires matching payment evidence." };
  } catch {
    return refused;
  }
}
