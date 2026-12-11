"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentAdmin, setAdminSessionCookie, setStaffChallengeCookie } from "@/lib/auth";
import { beginEnrollment, CHALLENGE_COOKIE, confirmEnrollment, finishStaffLogin, getStaffChallenge, replaceTemporaryPassword,
  freshStaffGuard, isEnrollmentStage, renewStaffFactor, revokeStaffSessions, STAFF_COOKIE } from "@/lib/staff-security";
import { staffPassword } from "@/lib/staff-accounts";
import { takeLimit, trustedClient } from "@/lib/shared-rate-limit";
import { logoutAdmin } from "../../actions";
import type { IdentityResult } from "@/app/actions/identity";

const denied = { error: "Verification failed. Check your credentials or wait for a new authenticator code." };

export async function verifyStaff(_state: IdentityResult, form: FormData): Promise<IdentityResult> {
  let destination: string;
  try {
    const store = await cookies();
    const token = store.get(STAFF_COOKIE)?.value;
    const challenge = await getStaffChallenge(store.get(CHALLENGE_COOKIE)?.value, token);
    if (!challenge || !await takeLimit("staff-mfa-origin", trustedClient(await headers()), 120, 300) ||
        !await takeLimit("staff-mfa-account", challenge.userId, 10, 300) ||
        !await takeLimit("staff-mfa-challenge", challenge.digest, 8, 300)) return denied;
    if (challenge.purpose === "TEMP") {
      const password = staffPassword.safeParse(form.get("password"));
      if (!password.success) return { error: "Use at least 16 characters and at most 72 UTF-8 bytes." };
      const token = await replaceTemporaryPassword(challenge, password.data, form.get("proof"));
      if (!token) return denied;
      await setStaffChallengeCookie(token);
      destination = "/admin/login/verify";
    } else if (isEnrollmentStage(challenge.purpose)) {
      const result = await confirmEnrollment(challenge, form.get("otp"), token);
      if (!result) return denied;
      await setAdminSessionCookie(result.token);
      return { message: `Save these recovery codes offline. Each code works once and expires after one year.\n\n${result.codes.join("\n")}` };
    } else if (challenge.purpose === "ACTIVATION" || form.get("method") === "recovery") {
      const proof = form.get("proof");
      if (typeof proof !== "string" || proof.length > 80) return denied;
      const token = await beginEnrollment(challenge, proof, challenge.purpose === "LOGIN");
      if (!token) return denied;
      await setStaffChallengeCookie(token);
      destination = "/admin/login/verify";
    } else if (challenge.purpose === "LOGIN") {
      const token = await finishStaffLogin(challenge, form.get("otp"));
      if (!token) return denied;
      await setAdminSessionCookie(token);
      destination = challenge.returnTo;
    } else {
      return denied;
    }
  } catch {
    return denied;
  }
  redirect(destination);
}

export async function updateStaffFactor(_state: IdentityResult, form: FormData): Promise<IdentityResult> {
  const staff = await getCurrentAdmin();
  if (!staff || !await takeLimit("staff-fresh-account", staff.userId, 10, 300)) return denied;
  const method = form.get("method");
  if (method !== "replace" && method !== "codes") return denied;
  const guard = freshStaffGuard(staff, null, method === "replace" ? "AUTHENTICATOR_REPLACE" : "RECOVERY_CODES_RENEW",
    staff.userId, form.get("currentPassword"), form.get("otp"));
  try {
    const result = await renewStaffFactor(staff, guard, method === "replace");
    if (!result) return denied;
    if (result.codes) return { message: `Save these recovery codes offline. Each code works once and expires after one year.\n\n${result.codes.join("\n")}` };
    await setStaffChallengeCookie(result.token);
  } catch {
    return denied;
  }
  redirect("/admin/login/verify");
}

export async function revokeStaffSession(form: FormData) {
  const staff = await getCurrentAdmin();
  if (!staff) return;
  const submitted = form.get("session");
  if (typeof submitted !== "string" || (submitted !== "all" && !/^[\da-f-]{36}$/.test(submitted))) return;
  const id = submitted === "all" ? undefined : submitted;
  await revokeStaffSessions(staff, id);
  if (!id || id === staff.sessionId) return logoutAdmin();
  redirect("/admin/staff/security");
}
