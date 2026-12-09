import Link from "next/link";
import { requestVerification, verifyMailbox } from "@/app/actions/identity";
import { IdentityForm } from "@/components/IdentityForm";

export default function VerifyEmailPage() {
  return <main className="mx-auto max-w-lg space-y-5 px-5 py-12">
    <h1 className="text-3xl font-semibold">Verify your email</h1>
    <IdentityForm action={verifyMailbox} submit="Verify email" receiveToken />
    <h2 className="text-xl font-medium">Request a new link</h2>
    <IdentityForm action={requestVerification} submit="Send verification link">
      <label className="grid gap-1">Email<input name="email" type="email" autoComplete="email" required className="rounded-lg border p-2" /></label>
    </IdentityForm>
    <Link className="underline" href="/login">Sign in</Link>
  </main>;
}
