"use client";

import { useActionState } from "react";
import Link from "next/link";
import { issueGuestRecovery } from "@/app/actions/guest-recovery";

export function GuestRecoveryButton({ reference }: { reference: string }) {
  const [state, action, pending] = useActionState(issueGuestRecovery, null);
  return <section className="space-y-3 rounded-lg border bg-white p-4">
    <h2 className="font-medium">Open this guest order in another browser</h2>
    <form action={action}>
      <input type="hidden" name="reference" value={reference} />
      <button disabled={pending} className="underline">Generate a one-time code</button>
    </form>
    {state?.code && <div role="status" className="space-y-1 text-sm">
      <p>Use these values within 15 minutes. Generating a new code invalidates the previous code.</p>
      <p className="break-all">Reference <code>{reference}</code></p>
      <p className="break-all">Code <code>{state.code}</code></p>
      <Link href="/orders/recovery" className="underline">Open the recovery page</Link>
    </div>}
    {state?.message && <p role="status">{state.message}</p>}
  </section>;
}
