export function AuthenticatorCode() {
  return <label className="grid gap-1">Authenticator code
    <input name="otp" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}"
      maxLength={6} required className="rounded border p-2 tabular-nums" />
  </label>;
}

export function FreshCredentials() {
  return <fieldset className="grid gap-2 rounded border p-3">
    <legend className="px-1 text-sm font-medium">Verify this operation</legend>
    <label className="grid gap-1">Your current password
      <input name="currentPassword" type="password" autoComplete="current-password" required className="rounded border p-2" />
    </label>
    <AuthenticatorCode />
    <p className="text-xs text-slate-600">If you just used a code, wait for the next one in your app.</p>
  </fieldset>;
}
