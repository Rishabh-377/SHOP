import Link from "next/link";
import { requireAdminPage } from "@/lib/auth";
import { customerSegments, merchantCustomers } from "@/lib/merchant-customers";

export default async function AdminCustomersPage({ searchParams }: {
  searchParams: Promise<{ q?: string; segment?: string; after?: string }>;
}) {
  await requireAdminPage("/admin/customers", "customers.read");
  const { q, segment, after } = await searchParams;
  const result = await merchantCustomers({ query: q, segment, after });

  return <main className="space-y-5 p-5 sm:p-9">
    <h1 className="text-3xl font-semibold">Customers</h1>
    {result.sample && <p>Synthetic demo records</p>}
    <form className="flex flex-wrap items-end gap-3">
      <label className="grid gap-1">Name or email <input className="rounded border p-2" name="q" defaultValue={result.query} maxLength={120} /></label>
      <label className="grid gap-1">Segment <select className="rounded border p-2" name="segment" defaultValue={result.segment}>
        {Object.entries(customerSegments).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
      </select></label>
      <button className="rounded bg-slate-900 px-4 py-2 text-white">Filter</button>
    </form>
    {!result.customers.length && <p>No customer accounts match these filters.</p>}
    {!!result.customers.length && <div className="overflow-x-auto rounded-lg bg-white">
      <table className="w-full text-left text-sm">
        <thead><tr>{["Account", "Registered", "Email status", "Orders", "Captured / refunded (minor units)"]
          .map(label => <th key={label} scope="col" className="p-3">{label}</th>)}</tr></thead>
        <tbody>{result.customers.map(customer => <tr className="border-t" key={customer.id}>
          <th scope="row" className="p-3 font-normal"><Link className="font-semibold underline" href={`/admin/customers/${customer.id}`}>
            {customer.name || customer.email}</Link>{customer.name && <p>{customer.email}</p>}</th>
          <td className="whitespace-nowrap p-3">{customer.createdAt.toISOString().slice(0, 10)}</td>
          <td className="p-3">{customer.emailVerifiedAt ? "Verified" : "Unverified"}</td>
          <td className="p-3">{customer.orderCount} total · {customer.totals.reduce((count, row) => count + Number(row.paid), 0)} captured</td>
          <td className="p-3">{customer.totals.length ? customer.totals.map(row =>
            <div key={row.currency}>{row.currency.toUpperCase()} {String(row.gross)} / {String(row.refunded)}</div>) : "No captured purchases"}</td>
        </tr>)}</tbody>
      </table>
    </div>}
    {result.next && <Link className="underline" href={`?${new URLSearchParams({ q: result.query, segment: result.segment, after: result.next })}`}>
      Next page</Link>}
  </main>;
}
