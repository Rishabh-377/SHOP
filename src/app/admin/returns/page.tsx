import Link from "next/link";
import { IdentityForm } from "@/components/IdentityForm";
import { requireAdminPage } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { dispositions } from "@/lib/returns";
import { manageReturn } from "./actions";

const nextActions: Record<string, string[]> = {
  REQUESTED: ["APPROVE", "REJECT"], APPROVED: ["AWAIT_RETURN"], AWAITING_RETURN: ["RECEIVE"],
  RECEIVED: ["COMPLETE_INSPECTION"], INSPECTED: ["RESOLVE"],
};

export default async function AdminReturns({ searchParams }: { searchParams: Promise<{ status?: string; after?: string }> }) {
  const staff = await requireAdminPage("/admin/returns", "returns.read");
  const canReview = staff.permissions.includes("returns.write");
  const canRestock = staff.permissions.includes("returns.restock");
  const params = await searchParams;
  const status = Object.keys(nextActions).concat("REJECTED", "RESOLVED").find(value => value === params.status);
  const after = typeof params.after === "string" && /^[\w-]{1,128}$/.test(params.after) ? params.after : undefined;
  const page = await prisma.returnRequest.findMany({ where: { status }, take: 21,
    ...(after ? { cursor: { id: after }, skip: 1 } : {}), orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    include: { order: { select: { orderNumber: true } }, items: { include: {
      restock: { select: { quantity: true } }, orderItem: { select: { product: { select: { title: true } } } },
    } }, events: { take: 12, orderBy: { createdAt: "desc" } } } });
  return <main className="space-y-5 p-5 sm:p-9">
    <h1 className="text-3xl font-semibold">Returns</h1>
    <form className="flex flex-wrap items-end gap-3">
      <label className="grid">Status<select name="status" defaultValue={status ?? ""} className="rounded border p-2">
        <option value="">All returns</option>{Object.keys(nextActions).concat("REJECTED", "RESOLVED").map(value =>
          <option key={value}>{value}</option>)}
      </select></label><button className="rounded bg-slate-900 px-4 py-2 text-white">Filter returns</button>
    </form>
    {!page.length && <p>No return requests match this view.</p>}
    {page.slice(0, 20).map(entry => <article className="space-y-3 rounded-xl border bg-white p-4" key={entry.id}>
      <h2 className="text-lg font-semibold">{entry.order.orderNumber ?? entry.orderId} · {entry.status.toLowerCase().replaceAll("_", " ")}</h2>
      <p>{entry.reason.toLowerCase().replaceAll("_", " ")}{canReview && entry.comment && ` · ${entry.comment}`}</p>
      <ul className="space-y-3">{entry.items.map(item => <li key={item.id} className="rounded border p-3">
        <p>{item.orderItem.product.title} · {item.quantity} requested{item.received !== null && ` · ${item.received} received`}
          {item.disposition && ` · ${item.disposition.toLowerCase().replaceAll("_", " ")}`}</p>
        {item.restock && <p>{item.restock.quantity} units restored</p>}
        {canReview && entry.status === "RECEIVED" && <details><summary>Inspect item</summary>
          <IdentityForm action={manageReturn} submit="Save inspection">
            <input type="hidden" name="kind" value="inspect" /><input type="hidden" name="id" value={entry.id} /><input type="hidden" name="itemId" value={item.id} />
            <label>Received units <input className="rounded border p-2" name="received" type="number" min={0} max={item.quantity} defaultValue={item.received ?? undefined} required /></label>
            <label>Disposition <select name="disposition" className="rounded border p-2" defaultValue={item.disposition ?? "UNDER_REVIEW"}>
              {dispositions.map(value => <option key={value}>{value}</option>)}</select></label>
            <label>Staff inspection reason <input name="reason" maxLength={300} className="rounded border p-2" required /></label>
          </IdentityForm>
        </details>}
        {canRestock && entry.status === "INSPECTED" && item.disposition === "RESELLABLE" && !!item.received && !item.restock &&
          <details><summary>Approve stock restoration</summary>
            <IdentityForm action={manageReturn} submit="Restore received units">
              <input type="hidden" name="kind" value="restock" /><input type="hidden" name="id" value={entry.id} /><input type="hidden" name="itemId" value={item.id} />
              <label>Reason <input name="reason" maxLength={300} className="rounded border p-2" required /></label>
              <label><input type="checkbox" name="confirm" value="yes" required /> Restore {item.received} available units</label>
            </IdentityForm>
          </details>}
      </li>)}</ul>
      {canReview && !!nextActions[entry.status]?.length && <details><summary>Record a decision</summary>
        <IdentityForm action={manageReturn} submit="Save decision">
          <input type="hidden" name="kind" value="review" /><input type="hidden" name="id" value={entry.id} />
          <label>Decision <select name="stage" className="rounded border p-2">
            {nextActions[entry.status].map(value => <option key={value}>{value}</option>)}</select></label>
          <label>{["REQUESTED", "APPROVED"].includes(entry.status) ? "Customer-visible response" : "Private staff reason"}
            <input name="reason" maxLength={300} className="rounded border p-2" required /></label>
        </IdentityForm>
      </details>}
      {canReview && <details><summary>Review history</summary><ul>{entry.events.map(event =>
        <li key={event.id}>{event.action} · {event.createdAt.toLocaleDateString("en-US")}{event.reason && ` · ${event.reason}`}</li> )}</ul></details>}
      <p className="text-xs">Return reference {entry.id}</p>
      {staff.permissions.includes("refunds.read") && <Link className="underline" href={`/admin/refunds?order=${encodeURIComponent(entry.orderId)}`}>View order refunds</Link>}
    </article>)}
    {page[20] && <Link className="underline" href={`/admin/returns?${new URLSearchParams({ after: page[19].id, ...(status ? { status } : {}) })}`}>Next page</Link>}
  </main>;
}
