import Link from "next/link";
import { requireAdminPage } from "@/lib/auth";
import { activityGroups, merchantActivity } from "@/lib/merchant-activity";

export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ group?: string; q?: string; after?: string }> }) {
  await requireAdminPage("/admin/activity", "audit.read");
  const { group, q, after } = await searchParams;
  const activity = await merchantActivity({ group, query: q, after });
  return <main className="space-y-5 p-5 sm:p-9">
    <h1 className="text-3xl font-semibold">Merchant activity</h1>
    <form className="flex flex-wrap items-end gap-3">
      <label className="grid gap-1">Action or record ID <input className="rounded border p-2" name="q" maxLength={90} defaultValue={activity.query} /></label>
      <label className="grid gap-1">Category <select className="rounded border p-2" name="group" defaultValue={activity.group}>
        <option value="">All categories</option>
        {Object.entries(activityGroups).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
      </select></label>
      <button className="rounded bg-slate-900 px-4 py-2 text-white">Filter</button>
    </form>
    {!activity.entries.length && <p>No activity matches these filters.</p>}
    {!!activity.entries.length && <div className="overflow-x-auto rounded-lg bg-white">
      <table className="w-full text-left text-sm">
        <thead><tr>{["Recorded (UTC)", "Category", "Action", "Staff ID", "Target ID"]
          .map(label => <th key={label} scope="col" className="p-3">{label}</th>)}</tr></thead>
        <tbody>{activity.entries.map(event => <tr className="border-t" key={event.key}>
          <td className="whitespace-nowrap p-3"><time dateTime={event.occurred}>{event.occurred.replace("T", " ").slice(0, 19)}</time></td>
          <td className="p-3">{activityGroups[event.category]}</td>
          <td className="p-3">{event.action.toLowerCase().replaceAll("_", " ")}</td>
          <td className="break-all p-3">{event.actor ?? "System"}</td>
          <td className="break-all p-3">{event.target ?? "—"}</td>
        </tr>)}</tbody>
      </table>
    </div>}
    {activity.next && <Link className="underline" href={`?${new URLSearchParams({ q: activity.query, group: activity.group, after: activity.next })}`}>Next page</Link>}
  </main>;
}
