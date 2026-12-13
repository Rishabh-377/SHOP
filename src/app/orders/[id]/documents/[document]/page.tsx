import { notFound } from "next/navigation";
import { FinancialDocumentView } from "@/components/FinancialDocumentView";
import { findAccessibleOrder } from "@/lib/order-access";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function CustomerDocumentPage({ params }: { params: Promise<{ id: string; document: string }> }) {
  const { id, document } = await params;
  const order = await findAccessibleOrder(id);
  if (!order) notFound();
  const record = await prisma.financialDocument.findFirst({ where: { orderId: order.id, id: document } });
  if (!record) notFound();
  const invoice = record.kind === "CREDIT_NOTE" ?
    await prisma.financialDocument.findUnique({ where: { key: `INVOICE:${order.id}` } }) : record;
  if (!invoice) notFound();
  return <FinancialDocumentView document={record} invoice={invoice} />;
}
