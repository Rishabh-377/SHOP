import Link from "next/link";
import { requestPasswordReset } from "@/app/actions/identity";
import { IdentityForm } from "@/components/IdentityForm";

export default function ForgotPasswordPage() {
  return <main className="mx-auto max-w-lg space-y-5 px-5 py-12">
    <h1 className="text-3xl font-semibold">Recover your password</h1>
    <IdentityForm action={requestPasswordReset} submit="Request reset link">
      <label className="grid gap-1">Email<input name="email" type="email" autoComplete="email" required className="rounded-lg border p-2" /></label>
    </IdentityForm>
    <Link className="underline" href="/login">Back to sign in</Link>
  </main>;
}
