"use server";

import { revalidatePath } from "next/cache";
import type { IdentityResult } from "@/app/actions/identity";
import { getCurrentAdmin } from "@/lib/auth";
import { issueReturnCredit } from "@/lib/indian-documents";
import { prepareFreshGuard } from "@/lib/staff-security";

export async function approveReturnCredit(_: IdentityResult, form: FormData): Promise<IdentityResult> {
  const staff = await getCurrentAdmin("refunds.approve");
  const returnId = form.get("returnId");
  const refundId = form.get("refundId");
  if (!staff || typeof returnId !== "string" || !/^[\w-]{1,128}$/.test(returnId) ||
      typeof refundId !== "string" || !/^[\w-]{1,128}$/.test(refundId)) return { error: "Review the return and refund references." };
  try {
    const guard = await prepareFreshGuard(staff, "refunds.approve", "SYNTHETIC_RETURN_CREDIT", returnId, form);
    if (!await issueReturnCredit({ returnId, refundId, actorId: staff.userId }, guard)) {
      return { error: "The return, refund, and invoice did not qualify for this synthetic credit note." };
    }
    revalidatePath("/admin/financial-documents");
    return { message: "Synthetic credit note issued." };
  } catch {
    return { error: "Unable to issue the synthetic credit note. Review the ledger before retrying." };
  }
}
