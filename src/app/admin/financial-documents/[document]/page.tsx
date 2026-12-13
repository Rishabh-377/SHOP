import { notFound } from "next/navigation";
import { FinancialDocumentView } from "@/components/FinancialDocumentView";
import { requireAdminPage } from "@/lib/auth";
import { authorizeStaffMutation } from "@/lib/staff-security";
import { stockTransaction } from "@/lib/stock-transaction";

export const dynamic = "force-dynamic";

export default async function StaffDocumentPage({ params }: { params: Promise<{ document: string }> }) {
  const { document } = await params;
  const staff = await requireAdminPage("/admin/financial-documents", "finance.read");
  const result = await stockTransaction(async tx => {
    if (!await authorizeStaffMutation(tx, staff, "finance.read")) return null;
    const record = await tx.financialDocument.findUnique({ where: { id: document } });
    if (!record) return null;
    const invoice = record.kind === "CREDIT_NOTE" ?
      await tx.financialDocument.findUnique({ where: { key: `INVOICE:${record.orderId}` } }) : record;
    return invoice && { record, invoice };
  });
  if (!result) notFound();
  return <FinancialDocumentView document={result.record} invoice={result.invoice} />;
}
