import Link from "next/link";
import { resetPassword } from "@/app/actions/identity";
import { IdentityForm } from "@/components/IdentityForm";

export default function ResetPasswordPage() {
  return <main className="mx-auto max-w-lg space-y-5 px-5 py-12">
    <h1 className="text-3xl font-semibold">Set a new password</h1>
    <IdentityForm action={resetPassword} submit="Reset password" receiveToken>
      <label className="grid gap-1">New password<input name="password" type="password" minLength={12} required autoComplete="new-password" className="rounded-lg border p-2" /></label>
    </IdentityForm>
    <Link className="underline" href="/login">Back to sign in</Link>
  </main>;
}
