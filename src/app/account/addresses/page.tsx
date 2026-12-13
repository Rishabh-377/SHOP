import Link from "next/link";
import { redirect } from "next/navigation";
import { deleteCustomerAddress } from "@/app/actions/customer";
import { getCurrentCustomer } from "@/lib/auth";
import { indianJurisdictions, isIndianState } from "@/lib/indian-jurisdictions";
import { prisma } from "@/lib/prisma";
import { AddressForm } from "./AddressForm";

export default async function AddressesPage() {
  const customer = await getCurrentCustomer();
  if (!customer) redirect("/login?from=/account/addresses");
  const addresses = await prisma.address.findMany({ where: { userId: customer.userId }, orderBy: { isDefault: "desc" } });
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-5 py-12">
      <Link href="/account" className="underline">Back to account</Link>
      <h1 className="text-3xl font-semibold">Saved addresses</h1>
      {addresses.length ? <ul className="grid gap-3">
        {addresses.map((address) => (
          <li key={address.id} className="flex flex-wrap justify-between gap-3 rounded-xl border bg-white p-4">
            <div><strong>{address.name}</strong>{address.isDefault && <span className="ml-2 text-sm">Default</span>}
              <p>{address.street}</p><p>{address.city}, {address.country === "IN" && isIndianState(address.state) ? indianJurisdictions[address.state] : address.state} {address.postalCode} · {address.country}</p></div>
            <form action={async () => {
              "use server";
              await deleteCustomerAddress(address.id);
            }}><button aria-label={`Remove address for ${address.name}`} className="underline">Remove</button></form>
            <details className="w-full"><summary className="cursor-pointer underline">Edit address</summary><AddressForm address={address} country={address.country === "IN" ? "IN" : "US"} /></details>
          </li>
        ))}
      </ul> : <p>No saved addresses yet.</p>}
      <h2 className="text-xl font-semibold">Add a US address</h2>
      <AddressForm />
      <h2 className="text-xl font-semibold">Add an Indian address</h2>
      <AddressForm country="IN" />
    </main>
  );
}
