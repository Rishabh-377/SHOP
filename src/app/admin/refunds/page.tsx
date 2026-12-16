import { randomUUID } from "node:crypto";
import { FreshCredentials } from "@/components/admin/FreshCredentials";
import { IdentityForm } from "@/components/IdentityForm";
import { requireAdminPage } from "@/lib/auth";
import { refundLedgerEvidence, refundReportFilter, paymentReportMode } from "@/lib/financial-evidence";
import { financialSummary } from "@/lib/financial-summary";
import { prisma } from "@/lib/prisma";
import { committedAmount, hasUnresolvedRefundException, paymentEvidence, refundReasons, syntheticCommerce } from "@/lib/refunds";
import { refundExecutionEnabled } from "@/lib/stripe-refunds";
import { confirmRefund, declineRefund, submitRefund } from "./actions";

export default async function RefundsPage({ searchParams }: {
  searchParams: Promise<{ order?: string }>;
}) {
  const operator = await requireAdminPage("/admin/refunds", "refunds.read");
  const { order } = await searchParams;
  const summary = await financialSummary();
  const filter = typeof order === "string" && order.length <= 128 ? order : "";
  const [{ records, evidenceById }, exceptions] = await Promise.all([
    prisma.$transaction(async tx => {
      const records = await tx.refund.findMany({ where: { ...(filter ? { orderId: filter } : {}),
        ...refundReportFilter(summary.sample) }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 30, include: { order: { select: { orderNumber: true } } } });
      const evidenceById = await refundLedgerEvidence(tx, summary.sample, records.map(record => record.id));
      return { records, evidenceById };
    }, { isolationLevel: "Serializable" }),
    prisma.refundException.findMany({ take: 20, orderBy: { createdAt: "desc" }, select: { key: true, reason: true, amount: true, currency: true } }),
  ]);
  const canRequest = operator.permissions.includes("refunds.request");
  const balance = filter && canRequest ? await prisma.$transaction(async tx => {
    const selected = await tx.order.findUnique({ where: { id: filter } });
    if (!selected || await hasUnresolvedRefundException(tx, filter)) return null;
    const evidence = await paymentEvidence(tx, selected);
    return evidence ? { amount: selected.totalAmount - await committedAmount(tx, filter, evidence.currency), currency: evidence.currency } : null;
  }, { isolationLevel: "Serializable" }) : null;
  const razorpay = paymentReportMode(summary.sample) === "RAZORPAY_TEST";
  const executionEnabled = razorpay ? process.env.SHOP_ENABLE_RAZORPAY_TEST_REFUNDS === "1" : refundExecutionEnabled();
  const canApprove = operator.permissions.includes("refunds.approve") && (syntheticCommerce() || executionEnabled);
  return <main className="space-y-6 p-5 sm:p-9">
    <h1 className="text-3xl font-semibold">Refunds and captured sales</h1>
    {paymentReportMode(summary.sample) === "RAZORPAY_TEST" && <p>Razorpay INR sandbox only. Provider capture amounts do not represent bank settlements.</p>}
    {summary.sample && <p className="rounded border border-amber-400 bg-amber-50 p-3">Synthetic financial activity. No funds moved.</p>}
    {summary.exceptions > 0 && <p role="status">Financial totals may be incomplete while reconciliation cases are open.</p>}
    {(summary.unmatched.orders > 0 || summary.unmatched.refunds > 0) && <p role="status">
      Excluded for evidence review: {summary.unmatched.orders} orders and {summary.unmatched.refunds} refund records.
    </p>}
    <div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-left text-sm">
      <thead><tr>{["Currency", "Gross captured", "Successful refunds", "Outstanding refunds", "Net captured"].map(label =>
        <th key={label} scope="col" className="p-2">{label}</th>)}</tr></thead>
      <tbody>{summary.totals.map(entry => <tr key={entry.currency}>
        {[entry.currency.toUpperCase(), entry.gross, entry.successful, entry.outstanding, entry.net].map((value, i) =>
          <td className="border-t p-2" key={i}>{value.toString()}</td>)}
      </tr>)}</tbody>
    </table></div>
    <p className="text-sm">Amounts are in minor units. {summary.pending} pending payments, {summary.failed} failed payments, {summary.exceptions} reconciliation exceptions.</p>
    {filter && canRequest && !balance && <p>This order has no verified refundable balance or requires reconciliation.</p>}
    {balance && balance.amount > 0 && <section className="max-w-lg space-y-3">
      <h2 className="text-xl font-semibold">Request refund</h2>
      <p>{balance.amount} {balance.currency.toUpperCase()} minor units available.</p>
      <IdentityForm action={submitRefund} submit="Record refund request">
        <input type="hidden" name="orderId" value={filter} />
        <input type="hidden" name="requestKey" value={randomUUID()} />
        <label>Amount in minor units <input className="rounded border p-2" name="amount" type="number" min={razorpay ? 100 : 1} max={balance.amount} inputMode="numeric" required /></label>
        <label>Reason <select className="rounded border p-2" name="reason">{refundReasons.map(value =>
          <option value={value} key={value}>{value.toLowerCase().replaceAll("_", " ")}</option>)}</select></label>
        <label><input type="checkbox" name="confirm" value="yes" required /> I reviewed the amount and reason</label>
      </IdentityForm>
    </section>}
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">Recent refunds</h2>
      <p>Ledger entries with missing or conflicting evidence remain visible here for reconciliation.</p>
      {!summary.sample && !executionEnabled && <p>{razorpay ? "Razorpay" : "Stripe"} refund execution is disabled in this environment.</p>}
      {!records.length && <p>No refunds to display.</p>}
      <ul className="space-y-3">{records.map(record => <li className="rounded border bg-white p-4" key={record.id}>
        <p>{record.order.orderNumber ?? record.orderId} · {record.amount} {record.currency.toUpperCase()} minor units · {record.status.toLowerCase()}</p>
        {evidenceById.get(record.id) === "NEEDS_RECONCILIATION" && <p>Needs reconciliation · excluded from totals</p>}
        {summary.sample && record.currency === "inr" && <p className="text-xs">Refund reference {record.id}</p>}
        {canApprove && record.status === "REQUESTED" && record.requestedBy !== operator.userId && <details className="mt-2"><summary>Review approval</summary>
          <IdentityForm action={confirmRefund} submit={summary.sample ? "Confirm synthetic refund" : "Approve sandbox refund"}>
            <input type="hidden" name="refundId" value={record.id} />
      <FreshCredentials />
            <label><input type="checkbox" name="confirm" value="yes" required /> Approve this exact amount</label>
          </IdentityForm>
        </details>}
        {canRequest && record.status === "REQUESTED" && <details className="mt-2"><summary>Decline this request</summary>
          <IdentityForm action={declineRefund} submit="Decline refund request">
            <input type="hidden" name="refundId" value={record.id} />
            <label className="grid">Private reason<input name="note" maxLength={300} className="rounded border p-2" required /></label>
            <label><input type="checkbox" name="confirm" value="yes" required /> Release this commitment</label>
          </IdentityForm>
        </details>}
      </li>)}</ul>
    </section>
    {!!exceptions.length && <section><h2 className="text-xl font-semibold">Refund exceptions</h2><ul>{exceptions.map(item =>
      <li key={item.key}>{item.reason} · {item.amount} {item.currency.toUpperCase()} minor units</li>)}</ul></section>}
  </main>;
}
