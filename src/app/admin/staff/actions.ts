"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { clearAdminSessionCookie, getCurrentAdmin } from "@/lib/auth";
import { changeOwnStaffPassword, changeStaff } from "@/lib/staff-accounts";
import { opaqueToken, prepareFreshGuard } from "@/lib/staff-security";
import { takeLimit } from "@/lib/shared-rate-limit";

type Response = { message?: string; error?: string } | null;
const refused = { error: "Unable to record this staff change. Check your password and use a new authenticator code." };

export async function manageStaff(_state: Response, form: FormData): Promise<Response> {
  const actor = await getCurrentAdmin("staff.write");
  const password = form.get("currentPassword");
  if (!actor || typeof password !== "string" || !await takeLimit("staff-manage", actor.userId, 10, 300)) return refused;
  try {
    const fields = Object.fromEntries(form);
    if (fields.operation === "CREATE" && typeof fields.email === "string") fields.email = fields.email.trim().toLowerCase();
    const target = fields.operation === "CREATE" ? fields.email : fields.id;
    if (typeof target !== "string" || typeof fields.operation !== "string" ||
        (fields.operation === "RECOVER" && fields.verifiedRecipient !== "yes")) return refused;
    const guard = await prepareFreshGuard(actor, "staff.write", `STAFF_${fields.operation}`, target, form);
    const activation = fields.operation === "CREATE" || fields.operation === "RECOVER" ? opaqueToken() : undefined;
    if (!await changeStaff(actor, password, fields, guard, activation)) return refused;
    revalidatePath("/admin/staff");
    return { message: activation
      ? `Staff change recorded. Deliver this activation code separately from the password after confirming the recipient. It expires in 15 minutes.

${activation}`
      : "Staff change recorded." };
  } catch { return refused; }
}

export async function rotateStaffPassword(_state: Response, form: FormData): Promise<Response> {
  const actor = await getCurrentAdmin();
  const old = form.get("currentPassword");
  const next = form.get("password");
  if (!actor || typeof old !== "string" || typeof next !== "string" ||
      !await takeLimit("staff-password", actor.userId, 6, 300)) return refused;
  try {
    const guard = await prepareFreshGuard(actor, null, "PASSWORD_CHANGE", actor.userId, form);
    if (!await changeOwnStaffPassword(actor, old, next, guard)) return refused;
    await clearAdminSessionCookie();
  } catch { return refused; }
  redirect("/admin/login");
}
