import { paymentReportMode } from "@/lib/financial-evidence";
import Link from "next/link";
import { getMerchantSettings } from "@/lib/merchant-settings";
import { requireAdminPage } from "@/lib/auth";
import { merchantAnalytics, merchantReportingPeriod } from "@/lib/merchant-analytics";
import { reportingZone } from "@/lib/reporting-period";

const labels = {
  orders: "Orders placed", paid: "Verified paid orders", pending: "Awaiting fulfillment",
  delivered: "Recorded deliveries", returns: "Return requests", refundRequests: "Refund requests",
  customers: "Registered customers", returning: "Returning customers", active: "Active products",
  low: "Low-stock products", empty: "Out of stock",
} as const;

function ReportTable({ title, columns, rows }: { title: string; columns: string[]; rows: (string | number | bigint)[][] }) {
  return <section className="space-y-2 rounded border bg-white p-4">
    <h2 className="text-lg font-semibold">{title}</h2>
    {rows.length === 0 ? <p>No matching records.</p> :
      <div className="overflow-x-auto"><table className="w-full text-left text-sm">
        <thead><tr>{columns.map(column => <th scope="col" className="p-2" key={column}>{column}</th>)}</tr></thead>
        <tbody>{rows.map((row, i) => <tr key={i} className="border-t">{row.map((field, j) => <td key={j} className="p-2">{String(field)}</td>)}</tr>)}</tbody>
      </table></div>}
  </section>;
}

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ period?: string; start?: string; end?: string }> }) {
  const staff = await requireAdminPage("/admin/analytics", "finance.read");
  const params = await searchParams;
  const settings = await getMerchantSettings();
  const window = await merchantReportingPeriod(params, settings.reportingOffsetMinutes);
  const data = window ? await merchantAnalytics(window, settings.lowStockDefault) : null;
  const exportLinks = window && staff.permissions.includes("exports.read") ?
    [["Sales", "sales", "finance.read"], ["Orders", "orders", "orders.read"], ["Refunds", "refunds", "refunds.read"],
      ["Customer summaries", "customers", "customers.read"]] as const : [];
  return <main className="space-y-5 p-5 sm:p-9">
    <h1 className="text-3xl font-semibold">Analytics</h1>
    <Link className="underline" href="/admin/financial-documents">Invoices and credit notes</Link>
    <form className="flex flex-wrap items-end gap-3">
      <label className="grid">Period<select name="period" defaultValue={window?.period ?? "custom"} className="rounded border p-2">
        <option value="today">Today</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option>
        <option value="90">Last 90 days</option><option value="fy">Indian financial year to date</option><option value="custom">Custom range</option></select></label>
      <label className="grid">From<input className="rounded border p-2" type="date" name="start" defaultValue={window?.start} /></label>
      <label className="grid">Through<input className="rounded border p-2" type="date" name="end" defaultValue={window?.end} /></label>
      <button className="rounded bg-slate-900 px-4 py-2 text-white">Apply range</button>
    </form>
    {!data || !window ? <p role="alert">Choose a supported period or a custom range of up to 90 days.</p> : <>
      <p>{window.start} through {window.end} · {reportingZone(window.offsetMinutes)} {data.sample && "· Synthetic demo activity"}{paymentReportMode(data.sample) === "RAZORPAY_TEST" && "· Razorpay INR sandbox only"}</p>
      <div className="flex flex-wrap gap-4">{exportLinks.filter(([, , permission]) => staff.permissions.includes(permission)).map(([title, type]) =>
        <a key={type} className="underline" href={`/api/admin/exports?${new URLSearchParams({ type, period: window.period === "fy" ? "fy" : "custom", start: window.start, end: window.end })}`}>Export {title}</a>)}</div>
      <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">{(Object.keys(labels) as (keyof typeof labels)[]).map(key =>
        <div key={key} className="rounded border bg-white p-4"><dt>{labels[key]}</dt><dd className="text-2xl font-semibold">{data.metrics[key]}</dd></div>)}</dl>
      {(data.unmatched.orders > 0 || data.unmatched.refunds > 0) && <p>
        Evidence review across the ledger: {data.unmatched.orders} orders and {data.unmatched.refunds} refunds excluded from verified totals.
      </p>}
      <ReportTable title="Captured sales and refunds · minor units" columns={["Currency", "Gross captured", "Successful refunds", "Net captured", "Average paid order"]}
        rows={data.totals.map(row => [row.currency, row.gross, row.refunded, row.net, row.average])} />
      <ReportTable title="Tax and shipping detail · minor units"
        columns={["Currency", "Discounts", "Merchandise before tax", "Shipping before tax", "CGST", "SGST", "UTGST", "IGST", "Issued credits"]}
        rows={data.totals.map(row => [row.currency, row.discount, row.taxable, row.shipping, row.cgst, row.sgst, row.utgst, row.igst, row.creditNotes])} />
      <p className="text-sm">Captured totals include tax. Credit notes are shown separately from payment refunds. These are internal reports.</p>
      <ReportTable title="Daily order volume" columns={["Day", "Orders"]} rows={data.volume.map(row => [row.day, row.count])} />
      <ReportTable title="Daily captured sales" columns={["Day", "Currency", "Payments", "Amount · minor units"]} rows={data.sales.map(row => [row.day, row.currency, row.count, row.amount])} />
      <ReportTable title="Daily successful refunds" columns={["Day", "Currency", "Refunds", "Amount · minor units"]} rows={data.refunds.map(row => [row.day, row.currency, row.count, row.amount])} />
      <ReportTable title="Top products by captured units" columns={["Product", "Currency", "Units", "Merchandise value · minor units"]} rows={data.products.map(row => [row.name,row.currency,row.units,row.amount])} />
      <ReportTable title="Merchandise value by current category" columns={["Category", "Currency", "Units", "Value before order adjustments"]} rows={data.categories.map(row => [row.name,row.currency,row.units,row.amount])} />
      <ReportTable title="Customer purchase frequency" columns={["Paid orders in period", "Customers"]} rows={data.purchaseFrequency.map(row => [Number(row.count) === 3 ? "3+" : row.count, row.customers])} />
      <p className="text-sm">Returns and refund requests count events in the selected period. Pending fulfillment is the current status of orders placed in the period. Deliveries use the recorded delivery date. Customer totals and stock counts are current.</p>
    </>}
  </main>;
}
