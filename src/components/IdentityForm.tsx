"use client";

import { useActionState, useEffect, useState } from "react";
import type { IdentityResult } from "@/app/actions/identity";

export function IdentityForm({ action, submit, children, receiveToken = false, hideSubmit = false }: {
  action: (state: IdentityResult, data: FormData) => Promise<IdentityResult>;
  submit: string;
  children?: React.ReactNode;
  receiveToken?: boolean;
  hideSubmit?: boolean;
}) {
  const [state, submitAction, pending] = useActionState(action, null);
  const [token, setToken] = useState("");
  useEffect(() => {
    if (receiveToken && window.location.hash) {
      setToken(window.location.hash.slice(1));
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [receiveToken]);
  return <form action={submitAction} className="grid gap-3 rounded-xl border bg-white p-5">
    {receiveToken && <label className="grid gap-1 text-sm">One-time code
      <input name="token" type="password" autoComplete="off" className="rounded-lg border p-2"
        required maxLength={43} value={token} onChange={(event) => setToken(event.target.value)} />
    </label>}
    {children}
    {!hideSubmit && <button disabled={pending} className="rounded-lg bg-slate-900 px-4 py-2 text-white">{submit}</button>}
    {state?.message && <p role="status" className="whitespace-pre-line break-all">{state.message}</p>}
    {state?.error && <p role="alert">{state.error}</p>}
  </form>;
}
