import { redirect } from "next/navigation";
import { IdentityForm } from "@/components/IdentityForm";
import { getCurrentAdmin } from "@/lib/auth";
import { rotateStaffPassword } from "../actions";

export default async function StaffSecurityPage() {
  const staff = await getCurrentAdmin(undefined, true);
  if (!staff) redirect("/admin/login");
  return <main className="mx-auto w-full max-w-xl space-y-4 p-6">
    <h1 className="text-3xl font-semibold">Change staff password</h1>
    {staff.mustChangePassword && <p>Replace the temporary password to access merchant tools.</p>}
    <IdentityForm action={rotateStaffPassword} submit="Change password and sign out">
      <label className="grid">Current password<input name="currentPassword" type="password" autoComplete="current-password" required className="rounded border p-2" /></label>
      <label className="grid">New password<input name="password" type="password" minLength={16} autoComplete="new-password" required className="rounded border p-2" /></label>
    </IdentityForm>
  </main>;
}
