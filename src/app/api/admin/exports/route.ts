import { captureLedgerEvidence, paymentReportMode, refundLedgerEvidence, refundReportFilter } from "@/lib/financial-evidence";
import { getMerchantSettings } from "@/lib/merchant-settings";
import type { Prisma } from "@/generated/prisma/client";
import { authorizeStaffMutation } from "@/lib/staff-security";
import { stockTransaction } from "@/lib/stock-transaction";
import { getCurrentAdmin } from "@/lib/auth";
import { encodeCsv } from "@/lib/csv";
import { merchantAnalytics, merchantReportingPeriod, reportOrderScope } from "@/lib/merchant-analytics";
import { prisma } from "@/lib/prisma";
import { syntheticCommerce } from "@/lib/refunds";
import { takeLimit } from "@/lib/shared-rate-limit";
import type { Permission } from "@/lib/staff-permissions";

const allowed = {
  orders: "orders.read", products: "products.read", inventory: "inventory.read",
  sales: "finance.read", refunds: "refunds.read", customers: "customers.read",
} satisfies Record<string, Permission>;
const maxRows = 1000;
const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin" };

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const type = Object.keys(allowed).find(key => key === query.get("type")) as keyof typeof allowed | undefined;
  const staff = await getCurrentAdmin("exports.read");
  if (!type || !staff?.permissions.includes(allowed[type])) return new Response(null, { status: 404, headers: privateHeaders });
  if (!await takeLimit("staff-exports", staff.userId, 12, 60)) return new Response(null, { status: 429, headers: privateHeaders });
  const settings = await getMerchantSettings();
  const window = await merchantReportingPeriod(Object.fromEntries(query), settings.reportingOffsetMinutes);
  if (!window) return new Response("Choose a valid date range.", { status: 400, headers: privateHeaders });
  const scope = syntheticCommerce();
  const mode = paymentReportMode(scope);
  const where = { createdAt: { gte: window.from, lt: window.until } };
  const take = maxRows + 1;
  const orderBy = [{ createdAt: "desc" }, { id: "desc" }] as const;
  let report;
  try {
    if (type === "sales") {
      const { totals } = await merchantAnalytics(window, settings.lowStockDefault);
      report = [["currency", "gross_minor", "refunds_minor", "net_minor", "paid_orders", "discount_minor", "taxable_minor", "shipping_net_of_gst_minor", "cgst_minor", "sgst_minor", "utgst_minor", "igst_minor", "credit_notes_minor", "sample", "payment_scope"],
        ...totals.map(row => [row.currency, row.gross, row.refunded, row.net, row.paid, row.discount, row.taxable, row.shipping, row.cgst, row.sgst, row.utgst, row.igst, row.creditNotes, scope, mode])];
    } else if (type === "orders") {
      report = await stockTransaction(async tx => {
        const list = await tx.order.findMany({ where: { ...where, ...reportOrderScope(scope) }, take, orderBy: [...orderBy],
          select: { id: true, orderNumber: true, paymentStatus: true, fulfillmentStatus: true, currency: true, subtotalAmount: true, discountAmount: true,
            shippingAmount: true, taxAmount: true, totalAmount: true, createdAt: true } });
        const evidence = await captureLedgerEvidence(tx, scope, list.map(row => row.id));
        return [["reference", "payment_status", "fulfillment_status", "currency", "subtotal_minor", "discount_minor", "shipping_minor", "tax_minor", "amount_minor", "created_at", "capture_evidence", "payment_scope"],
          ...list.map(row => [row.orderNumber, row.paymentStatus, row.fulfillmentStatus, row.currency ?? "unverified", row.subtotalAmount, row.discountAmount,
            row.shippingAmount, row.taxAmount, row.totalAmount, row.createdAt.toISOString(),
            evidence.has(row.id) ? "VERIFIED_CAPTURE" : ["PAID", "REFUNDED"].includes(row.paymentStatus) || !row.currency ? "NEEDS_RECONCILIATION" : "LEDGER_ONLY", mode])];
      });
    } else if (type === "refunds") {
      report = await stockTransaction(async tx => {
        const list = await tx.refund.findMany({ where: { ...where, ...refundReportFilter(scope) }, take, orderBy: [...orderBy],
          select: { id: true, amount: true, status: true, currency: true, createdAt: true, order: { select: { orderNumber: true } } } });
        const evidence = await refundLedgerEvidence(tx, scope, list.map(row => row.id));
        return [["order", "amount_minor", "currency", "status", "requested_at", "sample", "financial_evidence", "payment_scope"],
          ...list.map(row => [row.order.orderNumber, row.amount, row.currency, row.status, row.createdAt.toISOString(), scope, evidence.get(row.id) ?? "NEEDS_RECONCILIATION", mode])];
      });
    } else if (type === "customers") {
      const list = await prisma.user.findMany({ where: { ...where, role: "CUSTOMER" }, take, orderBy: [...orderBy],
        select: { id: true, emailVerifiedAt: true, createdAt: true, _count: { select: { orders: { where: reportOrderScope(scope) } } } } });
      report = [["customer_id", "registered_at", "verified", "orders"],
        ...list.map(row => [row.id, row.createdAt.toISOString(), row.emailVerifiedAt !== null, row._count.orders])];
    } else {
      const productWhere: Prisma.ProductWhereInput = query.has("period") ? where : {};
      const list = await prisma.product.findMany({ where: productWhere, take, orderBy: [...orderBy],
        select: { title: true, slug: true, sku: true, description: true, priceInCents: true, currency: true, inventoryCount: true, reservedCount: true,
          imageUrl: true, isActive: true, category: { select: { slug: true } } } });
      report = type === "inventory" ? [["slug", "sku", "available", "reserved", "on_hand"],
        ...list.map(row => [row.slug, row.sku, row.inventoryCount, row.reservedCount, row.inventoryCount + row.reservedCount])] :
        [["sku", "slug", "title", "description", "price_minor", "available_stock", "category_slug", "image_path", "active", "currency"],
          ...list.map(row => [row.sku, row.slug, row.title, row.description, row.priceInCents, row.inventoryCount,
            row.category?.slug, row.imageUrl.startsWith("/") && !row.imageUrl.startsWith("//") ? row.imageUrl : "", row.isActive, row.currency])];
    }
    const rows = report.length - 1;
    const authorized = await stockTransaction(async tx => {
      if (!await authorizeStaffMutation(tx, staff, "exports.read", allowed[type])) return false;
      if (rows <= maxRows) await tx.auditLog.create({ data: { userId: staff.userId, action: "BUSINESS_DATA_EXPORTED",
        details: JSON.stringify({ type, start: window.start, end: window.end, rows }) } });
      return true;
    });
    if (!authorized) return new Response(null, { status: 404, headers: privateHeaders });
    if (rows > maxRows) return new Response("Refine the date range to at most 1,000 records.", { status: 422, headers: privateHeaders });
    return new Response(encodeCsv(report), { headers: { ...privateHeaders, "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="shop-${type}.csv"` } });
  } catch {
    return new Response("Export unavailable.", { status: 503, headers: privateHeaders });
  }
}
