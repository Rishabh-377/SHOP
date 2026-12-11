import Link from "next/link";
import { IdentityForm } from "@/components/IdentityForm";
import { FreshCredentials } from "@/components/admin/FreshCredentials";
import { requireAdminPage } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { staffRoles } from "@/lib/staff-permissions";
import { manageStaff } from "./actions";

function RoleSelect({ value }: { value?: string | null }) {
  return <label className="grid">Staff role<select className="rounded border p-2" name="role" defaultValue={value ?? "ANALYST"}>
    {staffRoles.map(role => <option key={role}>{role}</option>)}</select></label>;
}

export default async function StaffPage({ searchParams }: { searchParams: Promise<{ after?: string }> }) {
  const owner = await requireAdminPage("/admin/staff", "staff.write");
  const { after } = await searchParams;
  const cursor = typeof after === "string" && /^[\w-]{1,128}$/.test(after) ? after : undefined;
  const team = await prisma.user.findMany({ where: { role: "ADMIN" }, orderBy: { id: "asc" }, take: 26,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: { id: true, email: true, name: true, staffRole: true, staffDisabledAt: true, staffMustChangePassword: true, staffAuthenticator: { select: { userId: true } } } });
  return <main className="space-y-5 p-5 sm:p-9">
    <h1 className="text-3xl font-semibold">Staff</h1>
    <details className="max-w-xl"><summary className="cursor-pointer underline">Create staff account</summary>
      <IdentityForm action={manageStaff} submit="Create staff account">
        <input type="hidden" name="operation" value="CREATE" />
        <label className="grid">Staff name<input className="rounded border p-2" name="name" maxLength={100} required /></label>
        <label className="grid">Staff email<input className="rounded border p-2" name="email" type="email" required /></label>
        <RoleSelect />
        <label className="grid">Temporary password<input className="rounded border p-2" name="temporaryPassword" type="password" minLength={16} autoComplete="new-password" required /></label>
        <p className="text-sm">Share the temporary password through a private channel. Staff must replace it before accessing the dashboard.</p>
        <FreshCredentials />
      </IdentityForm>
    </details>
    <ul className="space-y-3">{team.slice(0, 25).map(staff => <li key={staff.id} className="rounded-xl border bg-white p-4">
      <p className="break-all font-semibold">{staff.name || staff.email} · {staff.staffRole ?? "Unassigned"}</p>
      <p>{staff.staffAuthenticator ? "Authenticator enrolled" : "Authenticator enrollment needed"}</p>
      <p>{staff.staffDisabledAt ? "Disabled" : staff.staffMustChangePassword ? "Password change required" : "Active"}</p>
      {staff.id !== owner.userId && <details><summary className="cursor-pointer underline">Manage {staff.name || "staff member"}</summary>
        <IdentityForm action={manageStaff} submit="Confirm staff change">
          <input type="hidden" name="id" value={staff.id} />
          <label className="grid">Action<select className="rounded border p-2" name="operation">
            <option value="ROLE">Change role</option><option value="REVOKE">Revoke sessions</option>
            {!staff.staffDisabledAt && staff.staffRole !== "OWNER" && <option value="RECOVER">Authorize authenticator recovery</option>}
            {staff.staffDisabledAt ? <option value="ENABLE">Reactivate account</option> : <option value="DISABLE">Disable account</option>}
          </select></label>
          <RoleSelect value={staff.staffRole} />
          {staff.staffRole !== "OWNER" && !staff.staffDisabledAt && <label>
            <input name="verifiedRecipient" type="checkbox" value="yes" /> I verified the recipient’s identity for recovery
          </label>}
          <FreshCredentials />
        </IdentityForm>
      </details>}
    </li>)}</ul>
    {team[25] && <Link className="underline" href={`?after=${encodeURIComponent(team[24].id)}`}>Next page</Link>}
  </main>;
}
