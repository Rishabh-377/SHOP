import { redirect } from "next/navigation";
import { IdentityForm } from "@/components/IdentityForm";
import { FreshCredentials } from "@/components/admin/FreshCredentials";
import { getCurrentAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { rotateStaffPassword } from "../actions";
import { revokeStaffSession, updateStaffFactor } from "../../login/verify/actions";

export default async function StaffSecurityPage() {
  const staff = await getCurrentAdmin();
  if (!staff) redirect("/admin/login");
  const now = new Date();
  const sessions = await prisma.staffSession.findMany({ where: { userId: staff.userId, version: staff.version,
    revokedAt: null, expiresAt: { gt: now }, seenAt: { gt: new Date(now.getTime() - 30 * 60_000) } },
    orderBy: { seenAt: "desc" }, take: 50, select: { id: true, seenAt: true, createdAt: true } });
  return <main className="mx-auto w-full max-w-2xl space-y-6 p-6">
    <h1 className="text-3xl font-semibold">Staff security</h1>
    <p>Authenticator enrolled. Keep your recovery codes in a private offline location.</p>
    <section className="space-y-2">
      <h2 className="text-xl font-semibold">Active sessions</h2>
      <ul className="space-y-2">{sessions.map(session => <li key={session.id} className="rounded border bg-white p-3">
        <p>{session.id === staff.sessionId ? "Current session" : "Staff session"}</p>
        <p className="text-sm">Signed in {session.createdAt.toISOString()} · Last active {session.seenAt.toISOString()}</p>
        <form action={revokeStaffSession}><input type="hidden" name="session" value={session.id} />
          <button className="underline" type="submit">Revoke session</button></form>
      </li>)}</ul>
      <form action={revokeStaffSession}><input type="hidden" name="session" value="all" />
        <button className="underline" type="submit">Sign out everywhere</button></form>
    </section>
    <details><summary className="cursor-pointer underline">Change staff password</summary>
      <IdentityForm action={rotateStaffPassword} submit="Change password and sign out">
        <FreshCredentials />
        <label className="grid">New password<input name="password" type="password" minLength={16} autoComplete="new-password" required className="rounded border p-2" /></label>
      </IdentityForm>
    </details>
    <details><summary className="cursor-pointer underline">Replace authenticator</summary>
      <IdentityForm action={updateStaffFactor} submit="Begin replacement"><input type="hidden" name="method" value="replace" /><FreshCredentials /></IdentityForm>
    </details>
    <details><summary className="cursor-pointer underline">Regenerate recovery codes</summary>
      <IdentityForm action={updateStaffFactor} submit="Generate new recovery codes"><input type="hidden" name="method" value="codes" /><FreshCredentials /></IdentityForm>
    </details>
  </main>;
}
