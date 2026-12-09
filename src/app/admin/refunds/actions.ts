"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentAdmin } from "@/lib/auth";
import { approveRefund, refundReasons, requestRefund, syntheticCommerce } from "@/lib/refunds";
import { executeRefund, refundExecutionEnabled } from "@/lib/stripe-refunds";

const requestSchema = z.object({
  orderId: z.string().min(1).max(128), requestKey: z.uuid(), reason: z.enum(refundReasons),
  amount: z.string().regex(/^\d{1,10}$/).transform(Number), confirm: z.literal("yes"),
});

export async function submitRefund(_state: { message?: string; error?: string } | null, form: FormData) {
  const operator = await getCurrentAdmin();
  if (!operator) return { error: "Unable to submit this request." };
  const parsed = requestSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Enter the amount in minor units and confirm the request." };
  try {
    const refund = await requestRefund({ ...parsed.data, key: parsed.data.requestKey, actor: operator.userId });
    if (!refund) return { error: "No refundable balance or payment evidence is available for this request." };
    revalidatePath("/admin/refunds");
    return { message: "Refund request recorded for approval." };
  } catch {
    return { error: "Unable to record this refund. Retry using the same request." };
  }
}

export async function confirmRefund(_state: { message?: string; error?: string } | null, form: FormData) {
  const operator = await getCurrentAdmin();
  const id = form.get("refundId");
  if (!operator || typeof id !== "string" || id.length > 128 || form.get("confirm") !== "yes" ||
      (!syntheticCommerce() && !refundExecutionEnabled())) return { error: "Refund execution is unavailable." };
  try {
    const refund = await approveRefund(id, operator.userId);
    if (!refund) return { error: "This request requires approval by eligible staff." };
    if (refund.source === "SHOP") await executeRefund(id);
    revalidatePath("/admin/refunds");
    return { message: refund.source === "DEMO" ? "Synthetic refund confirmed." : "Refund approved. Check the ledger for provider confirmation." };
  } catch {
    return { error: "Unable to approve this refund. Check the ledger before retrying." };
  }
}
