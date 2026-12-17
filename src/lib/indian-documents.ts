import { z } from "zod";
import type { Order, Prisma } from "@/generated/prisma/client";
import { indianAddress, indianDestination } from "./indian-address";
import { indiaDate, indiaFinancialYear, indianTaxSettings, moneyField, taxClassification } from "./indian-tax";
import { checkedMinor } from "./money";
import { hasUnresolvedRefundException, lockOrder } from "./refunds";
import { localIndiaDemo } from "./local-demo-mode";
import { staffAllowed } from "./staff-permissions";
import type { FreshGuard } from "./staff-security";
import { stockTransaction } from "./stock-transaction";

const keys = ["taxable", "cgst", "sgst", "utgst", "igst"] as const;
type Component = typeof keys[number];
const components = z.object({ taxable: moneyField, cgst: moneyField, sgst: moneyField, utgst: moneyField, igst: moneyField });
const taxLine = components.extend({ tax: moneyField, gross: moneyField });
const purchaseLine = z.object({
  productId: z.string(), title: z.string(), description: z.string(), sku: z.string().nullable(), quantity: z.number().int().min(1).max(99),
  priceInCents: moneyField, gst: taxLine.extend({ classification: taxClassification, discount: moneyField }),
});
const invoiceSource = z.object({
  synthetic: z.literal(true), currency: z.literal("inr"), total: moneyField, shipping: moneyField, tax: moneyField,
  subtotal: moneyField, discount: moneyField, lines: z.array(purchaseLine).min(1),
  domestic: z.object({ supplier: indianTaxSettings, destination: indianDestination,
    shippingTax: taxLine, taxable: moneyField, components: components.omit({ taxable: true }) }),
  shippingAddress: indianAddress.omit({ phone: true }), billingAddress: indianAddress.omit({ phone: true }),
});
const allocatedLine = z.object({
  productId: z.string(), quantity: z.number().int().positive(), title: z.string(),
  classification: taxClassification, values: taxLine,
});
const creditSource = z.object({ invoiceNumber: z.string(), invoiceDate: z.iso.date(), lines: z.array(allocatedLine) });

export function parseInvoice(value: string) {
  try { return invoiceSource.safeParse(JSON.parse(value)).data; } catch { return undefined; }
}
export function parseCredit(value: string) {
  try { return creditSource.safeParse(JSON.parse(value)).data; } catch { return undefined; }
}

export function allocateReturnUnits(original: z.output<typeof components>, quantity: number, alreadyCredited: number, returned: number) {
  if (![quantity, alreadyCredited, returned].every(Number.isSafeInteger) || quantity < 1 || returned < 1 ||
      alreadyCredited < 0 || alreadyCredited + returned > quantity) throw new RangeError("Return quantities do not match the invoice.");
  const share = (key: Component) => {
    const originalAmount = BigInt(checkedMinor(original[key]));
    return Number(originalAmount * BigInt(alreadyCredited + returned) / BigInt(quantity) -
      originalAmount * BigInt(alreadyCredited) / BigInt(quantity));
  };
  const taxable = share("taxable"), cgst = share("cgst"), sgst = share("sgst"), utgst = share("utgst"), igst = share("igst");
  const tax = checkedMinor(cgst + sgst + utgst + igst);
  return { taxable, cgst, sgst, utgst, igst, tax, gross: checkedMinor(taxable + tax) };
}

async function nextNumber(tx: Prisma.TransactionClient, prefix: string, issuedAt: Date) {
  const financialYear = indiaFinancialYear(issuedAt);
  const sequence = await tx.financialDocumentSequence.upsert({
    where: { financialYear }, create: { financialYear, lastNumber: 1 },
    update: { lastNumber: { increment: 1 } }, select: { lastNumber: true },
  });
  const serial = sequence.lastNumber;
  if (!Number.isSafeInteger(serial) || serial < 1 || serial > 99_999_999) throw new Error("Financial document sequence is exhausted.");
  return { financialYear, number: `${prefix}/${String(financialYear).slice(-2)}/${String(serial).padStart(8, "0")}` };
}

export async function issueDispatchDocument(tx: Prisma.TransactionClient, order: Order, actorId: string, now = new Date()) {
  if (process.env.SHOP_ENV === "public-demo" || process.env.SHOP_PUBLIC_DEMO === "1") return false;
  if (!localIndiaDemo() || !order.orderNumber?.startsWith("DEMO-IN-") || order.paymentIntentId ||
      order.currency !== "inr" || order.paymentStatus !== "PAID" || !order.financialSnapshot) return false;
  const key = `INVOICE:${order.id}`;
  if (await tx.financialDocument.findUnique({ where: { key }, select: { id: true } })) return true;
  const snapshot = parseInvoice(order.financialSnapshot);
  if (!snapshot || snapshot.total !== order.totalAmount || snapshot.tax !== order.taxAmount) return false;
  const supplier = snapshot.domestic.supplier;
  const types = new Set(snapshot.lines.map(line => line.gst.classification.treatment));
  // Keep distinct document types for supplies with different obligations.
  if (supplier.registration === "REGULAR" &&
      (types.has("NON_GST") || (types.has("TAXABLE") && types.size !== 1))) return false;
  const kind = supplier.registration === "UNREGISTERED" ? "RECEIPT" : types.has("TAXABLE") ? "TAX_INVOICE" : "BILL_OF_SUPPLY";
  const serial = await nextNumber(tx, supplier.invoicePrefix, now);
  const document = await tx.financialDocument.create({ data: {
    ...serial, key, kind, orderId: order.id, currency: "inr", amount: snapshot.total,
    issuedAt: now, snapshot: JSON.stringify(snapshot),
  } });
  await tx.auditLog.create({ data: { userId: actorId, action: "SYNTHETIC_DISPATCH_DOCUMENT_ISSUED", targetId: document.id } });
  return true;
}

export async function issueReturnCredit(input: { returnId: string; refundId: string; actorId: string }, guard: FreshGuard) {
  if (process.env.SHOP_ENV === "public-demo" || process.env.SHOP_PUBLIC_DEMO === "1") return false;
  if (!localIndiaDemo()) return false;
  return stockTransaction(async tx => {
    if (!await guard(tx) || !await staffAllowed(tx, input.actorId, "refunds.approve")) return false;
    const returned = await tx.returnRequest.findUnique({ where: { id: input.returnId }, include: { items: { include: { orderItem: true } } } });
    if (!returned || !["INSPECTED", "RESOLVED"].includes(returned.status) || !await lockOrder(tx, returned.orderId)) return false;
    const existing = await tx.financialDocument.findUnique({ where: { returnId: returned.id } });
    if (existing) return existing.refundId === input.refundId;
    const refund = await tx.refund.findUnique({ where: { id: input.refundId } });
    if (!refund || refund.orderId !== returned.orderId || refund.status !== "SUCCEEDED" || refund.reason !== "RETURN" ||
        refund.currency !== "inr" || refund.source !== "DEMO" || !refund.confirmedAt ||
        await hasUnresolvedRefundException(tx, returned.orderId) ||
        await tx.financialDocument.findUnique({ where: { refundId: refund.id } })) return false;
    const invoice = await tx.financialDocument.findUnique({ where: { key: `INVOICE:${returned.orderId}` } });
    if (!invoice || invoice.kind !== "TAX_INVOICE") return false;
    const purchase = parseInvoice(invoice.snapshot);
    if (!purchase || purchase.shipping) return false;
    const now = new Date();
    if (indiaDate(now) > `${invoice.financialYear + 1}-11-30`) return false;
    const previous = await tx.financialDocument.findMany({ where: { orderId: returned.orderId, kind: "CREDIT_NOTE" } });
    const previousCredits = previous.map(item => parseCredit(item.snapshot));
    if (previousCredits.some(record => !record)) return false;
    const lines = [];
    for (const item of returned.items) {
      const line = purchase.lines.find(line => line.productId === item.orderItem.productId);
      if (!line || !item.received || item.received > item.quantity || item.orderItem.orderId !== returned.orderId) return false;
      const alreadyCredited = previousCredits.flatMap(entry => entry?.lines ?? [])
        .filter(entry => entry.productId === line.productId).reduce((total, item) => total + item.quantity, 0);
      lines.push({ productId: line.productId, title: line.title, classification: line.gst.classification, quantity: item.received,
        values: allocateReturnUnits(line.gst, line.quantity, alreadyCredited, item.received) });
    }
    const amount = checkedMinor(lines.reduce((total, line) => total + BigInt(line.values.gross), 0n));
    if (amount !== refund.amount) return false;
    const serial = await nextNumber(tx, purchase.domestic.supplier.invoicePrefix, now);
    const document = await tx.financialDocument.create({ data: {
      ...serial, key: `CREDIT:${returned.id}`, orderId: returned.orderId, refundId: refund.id, returnId: returned.id,
      kind: "CREDIT_NOTE", currency: "inr", issuedAt: now, amount,
      snapshot: JSON.stringify({ invoiceNumber: invoice.number, invoiceDate: indiaDate(invoice.issuedAt), lines }),
    } });
    await tx.auditLog.create({ data: { userId: input.actorId, action: "SYNTHETIC_RETURN_CREDIT_ISSUED", targetId: document.id } });
    return true;
  }, true);
}
