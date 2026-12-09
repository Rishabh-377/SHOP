import Link from "next/link";
import { redirect } from "next/navigation";
import { changeCustomerPassword, requestEmailChange, updateCustomerProfile } from "@/app/actions/identity";
import { logoutCustomer } from "@/app/actions/customer";
import { IdentityForm } from "@/components/IdentityForm";
import { getCurrentCustomer } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export default async function SecurityPage() {
  const customer = await getCurrentCustomer();
  if (!customer) redirect("/login?from=/account/security");
  const profile = await prisma.user.findFirst({ where: { id: customer.userId, role: "CUSTOMER" }, select: { name: true, phone: true } });
  return <main className="mx-auto max-w-2xl space-y-5 px-5 py-12">
    <Link href="/account" className="underline">Back to account</Link>
    <h1 className="text-3xl font-semibold">Profile and security</h1>
    <p>{customer.verified ? "Email verified" : "Email verification required for changing your mailbox."} {!customer.verified &&
      <Link href="/verify-email" className="underline">Verify email</Link>}</p>
    <h2 className="text-xl font-medium">Personal details</h2>
    <IdentityForm action={updateCustomerProfile} submit="Save profile">
      <label className="grid gap-1">Name<input className="rounded-lg border p-2" name="name" required maxLength={100} defaultValue={profile?.name ?? ""} /></label>
      <label className="grid gap-1">Phone<input className="rounded-lg border p-2" name="phone" type="tel" maxLength={40} defaultValue={profile?.phone ?? ""} /></label>
    </IdentityForm>
    {customer.verified && <>
      <h2 className="text-xl font-medium">Change email</h2>
      <IdentityForm action={requestEmailChange} submit="Verify new mailbox">
        <label className="grid gap-1">New email<input className="rounded-lg border p-2" name="email" type="email" autoComplete="email" required /></label>
        <label className="grid gap-1">Current password<input className="rounded-lg border p-2" name="currentPassword" type="password" autoComplete="current-password" required /></label>
      </IdentityForm>
    </>}
    <h2 className="text-xl font-medium">Change password</h2>
    <IdentityForm action={changeCustomerPassword} submit="Change password">
      <label className="grid gap-1">Current password<input className="rounded-lg border p-2" name="currentPassword" type="password" autoComplete="current-password" required /></label>
      <label className="grid gap-1">New password<input className="rounded-lg border p-2" name="password" type="password" minLength={12} autoComplete="new-password" required /></label>
    </IdentityForm>
    <form action={logoutCustomer}><button className="underline">Sign out of all devices</button></form>
  </main>;
}
