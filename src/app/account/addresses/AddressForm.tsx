"use client";

import { useActionState } from "react";
import { addCustomerAddress } from "@/app/actions/customer";

const fields = [
  ["name", "Full name", "name", 2], ["street", "Street address", "street-address", 5],
  ["city", "City", "address-level2", 2], ["state", "State", "address-level1", 2],
  ["postalCode", "Postal code", "postal-code", 3],
] as const;

export function AddressForm({ address }: { address?: Record<(typeof fields)[number][0], string> & { id: string; isDefault: boolean } }) {
  const [result, action, pending] = useActionState(addCustomerAddress, null);
  return (
    <form action={action} className="grid gap-4 rounded-2xl border bg-white p-5 sm:grid-cols-2">
      {address && <input type="hidden" name="addressId" value={address.id} />}
      {fields.map(([name, label, complete, min]) => (
        <label key={name} className="grid gap-1 text-sm font-medium">
          {label}<input name={name} defaultValue={address?.[name]} autoComplete={complete} required minLength={min} className="rounded-lg border p-2" />
        </label>
      ))}
      <label className="flex items-center gap-2"><input type="checkbox" name="isDefault" value="true" defaultChecked={address?.isDefault} /> Default shipping address</label>
      <button disabled={pending} className="rounded-lg bg-slate-900 px-4 py-2 text-white">Save address</button>
      {result?.error && <p role="alert">{result.error}</p>}
      {result?.success && <p role="status">Address saved.</p>}
    </form>
  );
}
