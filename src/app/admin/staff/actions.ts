"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { clearAdminSessionCookie, getCurrentAdmin } from "@/lib/auth";
import { changeOwnStaffPassword, changeStaff } from "@/lib/staff-accounts";
import { takeLimit } from "@/lib/shared-rate-limit";

type Response = { message?: string; error?: string } | null;
const refused = { error: "Unable to record this staff change. Check your password and the account state." };

export async function manageStaff(_state: Response, form: FormData): Promise<Response> {
  const actor = await getCurrentAdmin("staff.write");
  const password = form.get("currentPassword");
  if (!actor || typeof password !== "string" || !await takeLimit("staff-manage", actor.userId, 10, 300)) return refused;
  try {
    const fields = Object.fromEntries(form);
    if (fields.operation === "CREATE" && typeof fields.email === "string") fields.email = fields.email.trim().toLowerCase();
    if (!await changeStaff(actor, password, fields)) return refused;
    revalidatePath("/admin/staff");
    return { message: "Staff change recorded." };
  } catch { return refused; }
}

export async function rotateStaffPassword(_state: Response, form: FormData): Promise<Response> {
  const actor = await getCurrentAdmin(undefined, true);
  const old = form.get("currentPassword");
  const next = form.get("password");
  if (!actor || typeof old !== "string" || typeof next !== "string" ||
      !await takeLimit("staff-password", actor.userId, 6, 300)) return refused;
  try {
    if (!await changeOwnStaffPassword(actor, old, next)) return refused;
    await clearAdminSessionCookie();
  } catch { return refused; }
  redirect("/admin/login");
}
