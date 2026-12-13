import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdminPage } from "@/lib/auth";
import { indiaDate } from "@/lib/indian-tax";
import { formatMoney } from "@/lib/money";
import { stockTransaction } from "@/lib/stock-transaction";
import { authorizeStaffMutation } from "@/lib/staff-security";
import { FreshCredentials } from "@/components/admin/FreshCredentials";
import { IdentityForm } from "@/components/IdentityForm";
import { localIndiaDemo } from "@/lib/local-demo-mode";
import { approveReturnCredit } from "./actions";

export const dynamic = "force-dynamic";

export default async function StaffDocumentsPage() {
  const staff = await requireAdminPage("/admin/financial-documents", "finance.read");
  const documents = await stockTransaction(async tx => {
    if (!await authorizeStaffMutation(tx, staff, "finance.read")) return null;
    return tx.financialDocument.findMany({ orderBy: { issuedAt: "desc" }, take: 100, include: {
      order: { select: { orderNumber: true } },
    } });
  });
  if (!documents) notFound();
  return <main className="max-w-5xl space-y-5 p-5 sm:p-9">
    <h1 className="text-3xl font-semibold">Financial documents</h1>
    <p>Latest dispatch documents and credit notes</p>
    {documents.length ? <ul className="space-y-3">{documents.map(document =>
      <li key={document.id} className="rounded-lg border bg-white p-3">
        <Link className="underline" href={`/admin/financial-documents/${document.id}`}>{document.number}</Link>
        <p>{document.kind.replaceAll("_", " ").toLowerCase()} · {document.order.orderNumber} · {indiaDate(document.issuedAt)} · {formatMoney(document.amount, document.currency)}</p>
      </li>)}</ul> : <p>No issued documents.</p>}
    {localIndiaDemo() && staff.permissions.includes("refunds.approve") && <section className="space-y-3 rounded-lg border bg-white p-5">
      <h2 className="text-xl font-semibold">Issue a synthetic return credit note</h2>
      <p>Use a received and inspected return and its successful return refund. The refund must match the allocated invoice amount.</p>
      <IdentityForm action={approveReturnCredit} submit="Issue synthetic credit note">
        <label className="grid gap-1">Return reference<input name="returnId" className="rounded border p-2" required maxLength={128} /></label>
        <label className="grid gap-1">Refund reference<input name="refundId" className="rounded border p-2" required maxLength={128} /></label>
        <FreshCredentials />
      </IdentityForm>
    </section>}
  </main>;
}
