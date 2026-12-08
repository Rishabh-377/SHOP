"use client";

import { useActionState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { loginAdmin } from "@/app/admin/actions";
import { Lock, Shield, ArrowRight, Mail } from "lucide-react";

function AdminLoginForm() {
  const searchParams = useSearchParams();
  const from = searchParams.get("from") || "/admin";
  const [state, formAction, isPending] = useActionState(loginAdmin, null);

  return (
    <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200/80 p-8 shadow-xl space-y-6">
      <div className="text-center space-y-2">
        <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto mb-3 shadow-inner">
          <Shield className="w-7 h-7" />
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
          Admin Portal
        </h1>
        <p className="text-xs text-slate-500">
          Enter your administrative email and password to access dashboard controls.
        </p>
      </div>

      {state?.error && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 p-4 border border-red-200 text-xs font-semibold text-red-700"
        >
          {state.error}
        </div>
      )}

      <form action={formAction} className="space-y-4">
        <input type="hidden" name="from" value={from} />

        {/* Email Address */}
        <div>
          <label
            htmlFor="email"
            className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5"
          >
            Administrator Email
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
              <Mail className="w-4 h-4" />
            </div>
            <input
              type="email"
              id="email"
              name="email"
              required
              defaultValue="admin@shop.internal"
              placeholder="admin@shop.internal"
              className="w-full rounded-xl border border-slate-300 pl-10 pr-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus:ring-1 focus:ring-indigo-600"
            />
          </div>
        </div>

        {/* Password */}
        <div>
          <label
            htmlFor="passcode"
            className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5"
          >
            Password
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
              <Lock className="w-4 h-4" />
            </div>
            <input
              type="password"
              id="passcode"
              name="passcode"
              required
              placeholder="••••••••••••"
              className="w-full rounded-xl border border-slate-300 pl-10 pr-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus:ring-1 focus:ring-indigo-600"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={isPending}
          className="w-full flex items-center justify-center gap-2 rounded-xl bg-slate-900 py-3.5 px-6 text-sm font-semibold text-white shadow-md hover:bg-slate-800 active:scale-[0.99] disabled:bg-slate-300 disabled:cursor-not-allowed transition-all"
        >
          <span>{isPending ? "Authenticating..." : "Sign in to Dashboard"}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </form>

      {process.env.NODE_ENV !== "production" && (
        <div className="text-center pt-3 border-t border-slate-100 space-y-1">
          <p className="text-[11px] text-slate-500 font-medium">
            Development seed credentials: <code className="font-mono text-slate-700">admin@shop.internal</code> / <code className="font-mono text-slate-700">AdminPassword2026!Secure</code>
          </p>
        </div>
      )}
    </div>
  );
}

export default function AdminLoginPage() {
  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center px-4 py-12">
      <Suspense fallback={<div className="text-sm text-slate-500">Loading...</div>}>
        <AdminLoginForm />
      </Suspense>
    </div>
  );
}
