import Link from "next/link";
import { FreshCredentials } from "@/components/admin/FreshCredentials";
import { IdentityForm } from "@/components/IdentityForm";
import { requireAdminPage } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { razorpayConfig } from "@/lib/razorpay";
import { formatMoney } from "@/lib/money";
import { resolveProviderException, verifyProviderOrder } from "./actions";

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ q?: string; state?: string; cases?: string; after?: string }> }) {
  const staff = await requireAdminPage("/admin/payments", "reconciliation.read");
  const config = razorpayConfig();
  const params = await searchParams;
  if (!config) return <main className="space-y-5 p-5 sm:p-9"><h1 className="text-3xl font-semibold">Payment operations</h1>
    <p>Razorpay sandbox is unavailable in this environment.</p><Link href="/admin/reconciliation" className="underline">Stripe reconciliation</Link></main>;
  const scope = { account: config.account, environment: config.environment };
  const search = typeof params.q === "string" && /^[a-z0-9_-]{1,80}$/i.test(params.q) ? params.q : "";
  const states = ["READY", "CREATING", "LINKED", "CAPTURED", "EXPIRED"];
  const state = states.find(item => item === params.state);
  const resolvedCases = params.cases === "resolved";
  const caseCursor = typeof params.after === "string" && /^[a-f0-9]{64}$/.test(params.after) ? params.after : undefined;
  const [entries, issues] = await Promise.all([
    prisma.providerCheckout.findMany({
      where: { ...scope, provider: "RAZORPAY", ...(state ? { state } : {}), ...(search ? {
        OR: [{ providerOrderId: search }, { providerPaymentId: search }, { receipt: search }, { attemptId: search.replace(/^rz_/, "") }],
      } : {}) },
      select: { attemptId: true, providerOrderId: true, providerPaymentId: true, state: true, capturedAmount: true, createdAt: true, observedPaymentState: true,
        pollLastAt: true, pollNextAt: true, pollStoppedAt: true, pollFailures: true, pollLastError: true,
        attempt: { select: { status: true, reservationExpiresAt: true, totalAmount: true, reservations: { select: { status: true } } } },
        order: { select: { id: true, refunds: { select: { id: true, status: true, amount: true }, take: 20 } } },
      },
      orderBy: { createdAt: "desc" }, take: 50,
    }),
    prisma.providerPaymentIssue.findMany({
      where: { ...scope, resolvedAt: resolvedCases ? { not: null } : null },
      orderBy: [{ createdAt: resolvedCases ? "desc" : "asc" }, { key: "asc" }], take: 51,
      ...(caseCursor ? { cursor: { key: caseCursor }, skip: 1 } : {}),
    }),
  ]);
  return <main className="space-y-6 p-5 sm:p-9">
    <div><h1 className="text-3xl font-semibold">Payment operations</h1><p>Razorpay · INR · Sandbox only</p></div>
    <form className="flex flex-wrap items-end gap-3" method="get">
      <label className="grid gap-1">Payment or checkout reference<input name="q" defaultValue={search} maxLength={80} className="rounded border p-2" /></label>
      <label className="grid gap-1">Checkout state<select name="state" defaultValue={state ?? ""} className="rounded border p-2">
        <option value="">All states</option>{states.map(item => <option key={item}>{item}</option>)}
      </select></label>
      <button className="rounded bg-slate-900 px-4 py-2 text-white">Filter</button>
    </form>
    <section className="overflow-auto" aria-label="Razorpay transactions">
      <table className="w-full min-w-[48rem] bg-white text-left text-sm">
        <thead><tr>{["Checkout", "Provider order and payment", "Evidence", "Stock hold", "Created"].map(title =>
          <th key={title} scope="col" className="border-b p-3">{title}</th>)}</tr></thead>
        <tbody>{entries.map(entry => <tr key={entry.attemptId} className="border-b align-top">
          <td className="p-3 break-all">{entry.order ? <Link className="underline" href={`/admin/orders/${entry.order.id}`}>rz_{entry.attemptId}</Link> : <>rz_{entry.attemptId}</>}</td>
          <td className="p-3">{entry.providerOrderId ?? "Unconfirmed"}<br />{entry.providerPaymentId ?? "No captured payment"}</td>
          <td className="p-3">{entry.state} · quoted {formatMoney(entry.attempt.totalAmount, "inr")}
            {entry.observedPaymentState && entry.state !== "CAPTURED" && <> · {entry.observedPaymentState.toLowerCase()}</>}
            {entry.capturedAmount !== null && <> · captured {formatMoney(entry.capturedAmount, "inr")}</>}
            {entry.order?.refunds.map(refund => <div key={refund.id}>{refund.status} refund · {formatMoney(refund.amount, "inr")}</div>)}</td>
          <td className="p-3">{[...new Set(entry.attempt.reservations.map(hold => hold.status))].join(", ") || entry.attempt.status}
            <br />{entry.attempt.reservationExpiresAt?.toISOString()}</td>
          <td className="p-3">{entry.createdAt.toISOString()}
            {entry.pollLastAt && <div>Last check {entry.pollLastAt.toISOString()}</div>}
            {entry.pollNextAt && <div>Next check {entry.pollNextAt.toISOString()}</div>}
            {entry.pollLastError && <div role="status">{entry.pollFailures} failed provider checks</div>}
            {entry.pollStoppedAt && entry.state !== "CAPTURED" && <div>Automatic checks stopped. Review the case.</div>}
          </td>
        </tr>)}</tbody>
      </table>
      {!entries.length && <p className="p-3">No matching checkout records.</p>}
    </section>
    <section className="space-y-3"><h2 className="text-xl font-semibold">{resolvedCases ? "Resolved" : "Open"} reconciliation cases</h2>
      <Link className="underline" href={resolvedCases ? "/admin/payments" : "/admin/payments?cases=resolved"}>
        {resolvedCases ? "View open cases" : "View resolved cases"}
      </Link>
      {issues.length ? <ul className="space-y-2">{issues.slice(0, 50).map(issue => <li key={issue.key} className="break-all rounded border bg-white p-3">
        <p>{issue.reason.toLowerCase().replaceAll("_", " ")} · {issue.providerReference} · {issue.createdAt.toISOString()}
          {issue.amount !== null && <> · {issue.amount} {issue.currency} minor units</>}</p>
        {issue.resolvedAt && <details><summary>Resolution recorded {issue.resolvedAt.toISOString()}</summary>
          <p>{issue.resolutionActor} {issue.resolutionReason}</p><pre className="whitespace-pre-wrap">{issue.resolutionEvidence}</pre>
        </details>}
        {!issue.resolvedAt && staff.permissions.includes("reconciliation.write") && <details><summary>Verify and resolve case</summary>
          <IdentityForm action={resolveProviderException} submit="Verify resolution evidence">
            <input type="hidden" name="key" value={issue.key} />
            <label className="grid">Provider order ID<input name="orderId" required defaultValue={issue.providerOrderId ?? ""} maxLength={70} className="rounded border p-2" /></label>
            <label className="grid">Provider payment ID<input name="paymentId" required defaultValue={issue.providerReference.startsWith("pay_") ? issue.providerReference : ""} maxLength={70} className="rounded border p-2" /></label>
            <label className="grid">Provider refund ID<input name="refundId" defaultValue={issue.providerReference.startsWith("rfnd_") ? issue.providerReference : ""} maxLength={70} className="rounded border p-2" /></label>
            <label className="grid">Resolution reason<textarea name="reason" required maxLength={300} className="rounded border p-2" /></label>
            <FreshCredentials />
          </IdentityForm>
        </details>}
      </li>)}</ul> : <p>No {resolvedCases ? "resolved" : "open"} Razorpay cases.</p>}
      {issues.length > 50 && <Link className="underline" href={"/admin/payments?" + new URLSearchParams({
        cases: resolvedCases ? "resolved" : "open", after: issues[49].key,
      })}>Next cases</Link>}
    </section>
    {staff.permissions.includes("reconciliation.write") && <section className="space-y-3"><h2 className="text-xl font-semibold">Recheck provider evidence</h2>
      <p>Use a test-mode order ID from the provider dashboard. Late captures stay in review.</p>
      <IdentityForm action={verifyProviderOrder} submit="Fetch and verify evidence">
        <label className="grid">Provider order ID<input name="orderId" required maxLength={70} className="rounded border p-2" /></label>
        <label className="grid">Provider payment ID (optional)<input name="paymentId" maxLength={70} className="rounded border p-2" /></label>
        <FreshCredentials />
      </IdentityForm>
    </section>}
  </main>;
}
