"use client";

import { useActionState } from "react";
import { indianJurisdictions } from "@/lib/indian-jurisdictions";
import { addCustomerAddress } from "@/app/actions/customer";

const fields = [
  ["name", "Full name", "name", 2], ["street", "Street address", "street-address", 5],
  ["city", "City", "address-level2", 2], ["state", "State", "address-level1", 2],
  ["postalCode", "Postal code", "postal-code", 3],
] as const;

export function AddressForm({ address, country = "US" }: { country?: "IN" | "US"; address?: Record<(typeof fields)[number][0], string> &
  { id: string; isDefault: boolean; phone?: string | null; locality?: string | null; landmark?: string | null } }) {
  const [result, action, pending] = useActionState(addCustomerAddress, null);
  return (
    <form action={action} aria-label={`${address ? "Edit" : "Add"} ${country === "IN" ? "Indian" : "US"} address`} className="grid gap-4 rounded-2xl border bg-white p-5 sm:grid-cols-2">
      {address && <input type="hidden" name="addressId" value={address.id} />}
      <input type="hidden" name="country" value={country} />
      {country === "IN" && <>
        <label className="grid gap-1">Mobile<input className="rounded border p-2" name="phone" type="tel" autoComplete="tel" required defaultValue={address?.phone ?? ""} /></label>
        <label className="grid gap-1">Locality<input className="rounded border p-2" name="locality" required defaultValue={address?.locality ?? ""} /></label>
        <label className="grid gap-1">Landmark (optional)<input className="rounded border p-2" name="landmark" defaultValue={address?.landmark ?? ""} /></label>
        <label className="grid gap-1">State or union territory<select className="rounded border p-2" name="state" autoComplete="address-level1" required defaultValue={address?.state ?? ""}>
          <option value="">Select a state or territory</option>
          {Object.entries(indianJurisdictions).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
        </select></label>
      </>}
      {fields.filter(([name]) => country === "US" || name !== "state").map(([name, label, complete, min]) => (
        <label key={name} className="grid gap-1 text-sm font-medium">
          {country === "IN" && name === "postalCode" ? "PIN code" : label}<input name={name} defaultValue={address?.[name]} autoComplete={complete} required minLength={min} className="rounded-lg border p-2" />
        </label>
      ))}
      <label className="flex items-center gap-2"><input type="checkbox" name="isDefault" value="true" defaultChecked={address?.isDefault} /> Default shipping address</label>
      <button disabled={pending} className="rounded-lg bg-slate-900 px-4 py-2 text-white">Save address</button>
      {result?.error && <p role="alert">{result.error}</p>}
      {result?.success && <p role="status">Address saved.</p>}
    </form>
  );
}
