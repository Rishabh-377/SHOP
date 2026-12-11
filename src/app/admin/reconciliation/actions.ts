"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prepareFreshGuard } from "@/lib/staff-security";
import { getCurrentAdmin } from "@/lib/auth";
import { reviewDecisions, reviewReconciliation } from "@/lib/reconciliation-review";

export async function manageReconciliation(_state: { message?: string; error?: string } | null, form: FormData) {
  const admin = await getCurrentAdmin("reconciliation.write");
  const input = z.object({ kind: z.enum(["PAYMENT", "REFUND"]), evidenceId: z.string().min(1).max(220),
    decision: z.enum(reviewDecisions), note: z.string().trim().min(3).max(300) }).safeParse(Object.fromEntries(form));
  const refused = { error: "Unable to record the review. The state, independent approval or provider evidence may be missing." };
  if (!admin || !input.success) return refused;
  try {
    const guard = await prepareFreshGuard(admin, "reconciliation.write", `RECONCILIATION_${input.data.decision}`,
      `${input.data.kind}:${input.data.evidenceId}`, form);
    if (!await reviewReconciliation({ ...input.data, actor: admin.userId }, guard)) return refused;
    revalidatePath("/admin/reconciliation");
    return { message: "Case review recorded." };
  } catch {
    return refused;
  }
}
