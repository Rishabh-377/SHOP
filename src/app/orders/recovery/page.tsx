import { IdentityForm } from "@/components/IdentityForm";
import { redeemGuestRecovery } from "@/app/actions/guest-recovery";

export default function GuestRecoveryPage() {
  return <main className="mx-auto max-w-lg space-y-4 px-5 py-12">
    <h1 className="text-3xl font-semibold">Recover guest order access</h1>
    <p>Use the payment reference and one-time code generated in the original checkout browser. If you cannot generate a code, contact the store for review.</p>
    <IdentityForm action={redeemGuestRecovery} submit="Recover access">
      <label className="grid gap-1">Payment reference<input name="reference" className="rounded-lg border p-2" required maxLength={123} /></label>
      <label className="grid gap-1">Recovery code<input name="code" type="password" autoComplete="off" className="rounded-lg border p-2" required maxLength={43} /></label>
    </IdentityForm>
  </main>;
}
