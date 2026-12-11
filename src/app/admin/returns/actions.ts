"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { staffMutationGuard } from "@/lib/staff-security";
import { getCurrentAdmin } from "@/lib/auth";
import { dispositions, inspectReturnItem, restockReturnItem, reviewReturn, reviewStages } from "@/lib/returns";

const common = { id: z.string().min(1).max(128), reason: z.string().trim().min(3).max(300) };
const itemId = z.string().min(1).max(128);
const actionInput = z.discriminatedUnion("kind", [
  z.object({ ...common, kind: z.literal("review"), stage: z.enum(reviewStages) }),
  z.object({ ...common, kind: z.literal("inspect"), itemId, disposition: z.enum(dispositions),
    received: z.string().regex(/^\d{1,4}$/).transform(Number) }),
  z.object({ ...common, kind: z.literal("restock"), itemId, confirm: z.literal("yes") }),
]);

export async function manageReturn(_state: { message?: string; error?: string } | null, form: FormData) {
  const parsed = actionInput.safeParse(Object.fromEntries(form));
  const refused = { error: "Unable to apply that decision. Check the current status and item quantity." };
  if (!parsed.success) return refused;
  const permission = parsed.data.kind === "restock" ? "returns.restock" : "returns.write";
  const operator = await getCurrentAdmin(permission);
  if (!operator) return refused;
  try {
    const action = { ...parsed.data, actor: operator.userId };
    const guard = staffMutationGuard(operator, permission);
    const changed = action.kind === "review" ? await reviewReturn(action, guard) :
      action.kind === "inspect" ? await inspectReturnItem(action, guard) : await restockReturnItem(action, guard);
    if (!changed) return refused;
    revalidatePath("/admin/returns");
    revalidatePath("/orders/[id]", "page");
    return { message: "Return decision recorded." };
  } catch {
    return refused;
  }
}
