import { cookies } from "next/headers";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { IdentityForm } from "@/components/IdentityForm";
import { AuthenticatorCode } from "@/components/admin/FreshCredentials";
import { getCurrentAdmin } from "@/lib/auth";
import { CHALLENGE_COOKIE, getStaffChallenge, isEnrollmentStage, STAFF_COOKIE } from "@/lib/staff-security";
import { openSeed, provisioningUri } from "@/lib/staff-mfa-crypto";
import { logoutAdmin } from "../../actions";
import { verifyStaff } from "./actions";

export default async function VerifyStaffPage() {
  const store = await cookies();
  const challenge = await getStaffChallenge(store.get(CHALLENGE_COOKIE)?.value, store.get(STAFF_COOKIE)?.value).catch(() => null);
  const enrollment = challenge && isEnrollmentStage(challenge.purpose);
  if (!challenge && !await getCurrentAdmin()) redirect("/admin/login");
  const pending = enrollment ? challenge.pending : null;
  const setup = challenge && pending
    ? await (async () => {
      const seed = openSeed(pending, challenge.userId, "pending");
      const qr = await QRCode.toDataURL(provisioningUri(seed, challenge.user.email), { width: 232 });
      return { seed, qr };
    })().catch(() => null)
    : null;
  return <main className="mx-auto w-full max-w-lg space-y-4 px-4 py-10">
    <h1 className="text-3xl font-semibold">{!challenge ? "Staff security" : setup ? "Set up your authenticator" :
      challenge?.purpose === "TEMP" ? "Replace your temporary password" :
        challenge?.purpose === "ACTIVATION" ? "Activate your staff account" : "Verify your authenticator"}</h1>
    {setup && <div className="space-y-3 rounded-xl border bg-white p-4">
      <p>Scan this image with your authenticator app or enter the setup key manually. Confirm within five minutes.</p>
      <Image src={setup.qr} width={232} height={232} alt="Authenticator setup QR code" unoptimized />
      <p>Setup key <code className="break-all" data-testid="mfa-setup-key">{setup.seed}</code></p>
    </div>}
    {enrollment && !setup ? <p role="alert">Setup is unavailable. Contact an authorized operator.</p> :
      <IdentityForm action={verifyStaff} submit={setup ? "Confirm authenticator" : "Continue"} hideSubmit={!challenge}>
        {!challenge ? null : challenge.purpose === "TEMP" ? <><label className="grid gap-1">New password
          <input className="rounded border p-2" name="password" type="password" minLength={16} autoComplete="new-password" required />
        </label><label className="grid gap-1">Activation code
          <input className="rounded border p-2" name="proof" type="password" maxLength={43} autoComplete="off" required />
        </label></> : challenge?.purpose === "ACTIVATION" ? <label className="grid gap-1">Activation code
          <input className="rounded border p-2" name="proof" type="password" maxLength={43} autoComplete="off" required />
        </label> : <AuthenticatorCode />}
      </IdentityForm>}
    {challenge?.purpose === "LOGIN" && <details className="space-y-3">
      <summary className="cursor-pointer underline">Use a recovery code</summary>
      <p>A recovery code starts authenticator replacement. Keep the new device available.</p>
      <IdentityForm action={verifyStaff} submit="Use recovery code">
        <input type="hidden" name="method" value="recovery" />
        <label className="grid gap-1">Recovery code<input className="rounded border p-2" name="proof" type="password" maxLength={39} autoComplete="off" required /></label>
      </IdentityForm>
    </details>}
    <Link href={setup || !challenge ? "/admin" : "/admin/login"} className="underline">{setup || !challenge ? "Continue to merchant dashboard" : "Back to sign in"}</Link>
    {challenge && <form action={logoutAdmin}><button className="underline" type="submit">Cancel and sign out</button></form>}
  </main>;
}
