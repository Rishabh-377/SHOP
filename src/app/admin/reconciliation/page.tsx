import Link from "next/link";
import { FreshCredentials } from "@/components/admin/FreshCredentials";
import { IdentityForm } from "@/components/IdentityForm";
import { requireAdminPage } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { availableReviewDecisions } from "@/lib/reconciliation-review";
import { manageReconciliation } from "./actions";

export default async function ReconciliationPage({ searchParams }: { searchParams: Promise<{ kind?: string; after?: string }> }) {
  const staff = await requireAdminPage("/admin/reconciliation", "reconciliation.read");
  const params = await searchParams;
  const kind = params.kind === "refund" ? "REFUND" : "PAYMENT";
  const cursor = typeof params.after === "string" && /^[\w:-]{1,220}$/.test(params.after) ? params.after : undefined;
  const entries = kind === "PAYMENT"
    ? (await prisma.paymentReconciliation.findMany({
        take: 26, orderBy: [{ createdAt: "desc" }, { paymentIntentId: "desc" }],
        ...(cursor ? { cursor: { paymentIntentId: cursor }, skip: 1 } : {}),
      })).map(item => ({ id: item.paymentIntentId, reason: item.reason, createdAt: item.createdAt, currency: item.currency, amount: item.receivedAmount }))
    : (await prisma.refundException.findMany({
        take: 26, orderBy: [{ createdAt: "desc" }, { key: "desc" }],
        ...(cursor ? { cursor: { key: cursor }, skip: 1 } : {}),
      })).map(item => ({ id: item.key, reason: item.reason, createdAt: item.createdAt, currency: item.currency, amount: item.amount }));
  const reviews = new Map((await prisma.reconciliationReview.findMany({ where: { kind, evidenceId: { in: entries.map(item => item.id) } },
    include: { events: { take: 10, orderBy: { createdAt: "desc" } } } })).map(item => [item.evidenceId, item]));
  return <main className="space-y-5 p-5 sm:p-9">
    <h1 className="text-3xl font-semibold">Payment reconciliation</h1>
    <nav className="flex gap-4" aria-label="Exception type"><Link className="underline" href="/admin/reconciliation">Payments</Link>
      <Link className="underline" href="/admin/reconciliation?kind=refund">Refunds</Link></nav>
    {!entries.length && <p>No {kind.toLowerCase()} exceptions recorded.</p>}
    {entries.slice(0, 25).map(item => {
      const review = reviews.get(item.id);
      const status = review?.status ?? "OPEN";
      const actions = staff.permissions.includes("reconciliation.write") ? availableReviewDecisions(status) : [];
      return <article key={item.id} className="space-y-2 rounded-xl border bg-white p-4">
        <h2 className="font-semibold">{item.reason.toLowerCase().replaceAll("_", " ")} · {status.toLowerCase()}</h2>
        <p className="break-all">{item.id} · {item.amount} {item.currency.toUpperCase()} minor units</p>
        <p>{item.createdAt.toLocaleDateString("en-US")}{review?.assigneeId && ` · Staff assignee ${review.assigneeId}`}</p>
        {!!actions.length && <details><summary>Review case</summary>
          <IdentityForm action={manageReconciliation} submit="Save case decision">
            <input type="hidden" name="kind" value={kind} /><input type="hidden" name="evidenceId" value={item.id} />
            <label>Decision <select name="decision" className="rounded border p-2">{actions.map(action => <option key={action}>{action}</option>)}</select></label>
            <label className="grid">Private review note <textarea name="note" className="rounded border p-2" maxLength={300} required /></label>
      <FreshCredentials />
          </IdentityForm>
        </details>}
        {staff.permissions.includes("reconciliation.write") && !!review?.events.length && <details><summary>Case history</summary><ul>{review.events.map(event => <li key={event.id}>
          {event.status} · {event.createdAt.toLocaleDateString("en-US")} · {event.note}</li>)}</ul></details>}
      </article>;
    })}
    {entries[25] && <Link className="underline" href={`/admin/reconciliation?${new URLSearchParams({
      kind: kind.toLowerCase(), after: entries[24].id,
    })}`}>Next page</Link>}
  </main>;
}
