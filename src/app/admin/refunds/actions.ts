"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prepareFreshGuard, staffMutationGuard } from "@/lib/staff-security";
import { getCurrentAdmin } from "@/lib/auth";
import { approveRefund, rejectRefund, refundReasons, requestRefund, syntheticCommerce } from "@/lib/refunds";
import { razorpayClient, razorpayConfig } from "@/lib/razorpay";
import { executeRazorpayRefund } from "@/lib/razorpay-refunds";
import { executeRefund, refundExecutionEnabled } from "@/lib/stripe-refunds";

const requestSchema = z.object({
  orderId: z.string().min(1).max(128), requestKey: z.uuid(), reason: z.enum(refundReasons),
  amount: z.string().regex(/^\d{1,10}$/).transform(Number), confirm: z.literal("yes"),
});

export async function submitRefund(_state: { message?: string; error?: string } | null, form: FormData) {
  const operator = await getCurrentAdmin("refunds.request");
  if (!operator) return { error: "Unable to submit this request." };
  const parsed = requestSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Enter the amount in minor units and confirm the request." };
  try {
    const refund = await requestRefund({ ...parsed.data, key: parsed.data.requestKey, actor: operator.userId }, staffMutationGuard(operator, "refunds.request"));
    if (!refund) return { error: "No refundable balance or payment evidence is available for this request." };
    revalidatePath("/admin/refunds");
    return { message: "Refund request recorded for approval." };
  } catch {
    return { error: "Unable to record this refund. Retry using the same request." };
  }
}

export async function confirmRefund(_state: { message?: string; error?: string } | null, form: FormData) {
  const operator = await getCurrentAdmin("refunds.approve");
  const id = form.get("refundId");
  const config = razorpayConfig();
  if (!operator || typeof id !== "string" || id.length > 128 || form.get("confirm") !== "yes" ||
      (!syntheticCommerce() && !refundExecutionEnabled() && !(config && process.env.SHOP_ENABLE_RAZORPAY_TEST_REFUNDS === "1"))) return { error: "Refund execution is unavailable." };
  try {
    const guard = await prepareFreshGuard(operator, "refunds.approve", "REFUND_APPROVAL", id, form);
    const refund = await approveRefund(id, operator.userId, guard);
    if (!refund) return { error: "This request requires approval by eligible staff." };
    if (refund.source === "SHOP") await executeRefund(id);
    if (refund.source === "RAZORPAY" && config) await executeRazorpayRefund(config, razorpayClient(config), id);
    revalidatePath("/admin/refunds");
    return { message: refund.source === "DEMO" ? "Synthetic refund confirmed." : "Refund approved. Check the ledger for provider confirmation." };
  } catch {
    return { error: "Unable to approve this refund. Check the ledger before retrying." };
  }
}

export async function declineRefund(_state: { message?: string; error?: string } | null, form: FormData) {
  const operator = await getCurrentAdmin("refunds.request");
  const parsed = z.object({ refundId: z.string().min(1).max(128), note: z.string().trim().min(3).max(300),
    confirm: z.literal("yes") }).safeParse(Object.fromEntries(form));
  const refused = { error: "Only outstanding requests can be declined." };
  if (!operator || !parsed.success) return refused;
  try {
    if (!await rejectRefund(parsed.data.refundId, operator.userId, parsed.data.note, staffMutationGuard(operator, "refunds.request"))) return refused;
    revalidatePath("/admin/refunds");
    return { message: "Refund request declined and its commitment released." };
  } catch {
    return refused;
  }
}
