import { indianJurisdictions } from "@/lib/indian-jurisdictions";
import { parseCredit, parseInvoice } from "@/lib/indian-documents";
import { indiaDate } from "@/lib/indian-tax";
import { formatMoney } from "@/lib/money";
import { PrintDocument } from "./PrintDocument";

type FinancialDocument = { kind: string; number: string; issuedAt: Date; currency: string; amount: number; snapshot: string };

export function FinancialDocumentView({ document, invoice = document }: { document: FinancialDocument; invoice?: FinancialDocument }) {
  const sale = parseInvoice(invoice.snapshot);
  const credit = document.kind === "CREDIT_NOTE" ? parseCredit(document.snapshot) : undefined;
  if (!sale || (document.kind === "CREDIT_NOTE" && !credit)) return <p>Document unavailable.</p>;
  const { supplier, destination } = sale.domestic;
  const type = { TAX_INVOICE: "Tax invoice", BILL_OF_SUPPLY: "Bill of supply", RECEIPT: "Receipt", CREDIT_NOTE: "Credit note" }[document.kind];
  const address = sale.shippingAddress;
  const money = (amount: number) => formatMoney(amount, document.currency);
  const rows = credit ? credit.lines.map(line => ({ ...line, ...line.values, discount: 0, sku: null })) :
    sale.lines.map(line => ({ ...line, ...line.gst }));
  return <article className="mx-auto max-w-4xl space-y-6 px-5 py-12 print:p-0">
    <p className="font-semibold text-amber-900">Synthetic demonstration document · No funds collected</p>
    <h1 className="text-3xl font-bold">{type} {document.number}</h1>
    <p>Issued {indiaDate(document.issuedAt)} IST{credit && ` · Invoice ${credit.invoiceNumber}, issued ${credit.invoiceDate}`}</p>
    <div className="grid gap-5 sm:grid-cols-2">
      <section><h2 className="font-semibold">Supplier</h2><p>{supplier.legalName}</p>
        {supplier.tradeName && <p>{supplier.tradeName}</p>}<p>{supplier.registeredAddress}</p>
        {supplier.registration === "REGULAR" && <p>Demonstration GSTIN {supplier.gstin}</p>}
        <p>Dispatch location {supplier.dispatchAddress}</p>
      </section>
      <section><h2 className="font-semibold">Recipient and delivery</h2><p>{address.name}</p>
        <p>{[address.street, address.locality, address.landmark, address.city].filter(Boolean).join(", ")}</p>
        <p>{indianJurisdictions[address.state]} {address.postalCode}, India</p>
        <p>Place of supply {indianJurisdictions[destination.state]} ({destination.state})</p>
      </section>
    </div>
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-sm">
        <thead><tr>{["Item", "Qty", "HSN", "Taxable", "Discount", "GST", "Total"].map(label =>
          <th key={label} scope="col" className="border-b p-2">{label}</th>)}</tr></thead>
        <tbody>{rows.map((row, index) => <tr key={row.productId + index}>
          <td className="p-2">{row.title}{row.sku && <small className="block">{row.sku}</small>}</td>
          <td className="p-2">{row.quantity} NOS</td><td className="p-2">{row.classification.hsn}</td>
          <td className="p-2">{money(row.taxable)}</td><td className="p-2">{money(row.discount)}</td>
          <td className="p-2">{supplier.registration === "REGULAR" ? `${row.classification.rateBps / 100}% · ${money(row.tax)}` : "—"}</td>
          <td className="p-2">{money(row.gross)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <dl className="space-y-2">
      {!credit && <><div><dt className="inline font-semibold">Shipping </dt><dd className="inline">{money(sale.domestic.shippingTax.gross)}</dd></div>
        <div><dt className="inline font-semibold">Shipping GST </dt><dd className="inline">{money(sale.domestic.shippingTax.tax)}</dd></div></>}
      {(["cgst", "sgst", "utgst", "igst"] as const).map(key => {
        const amount = credit ? rows.reduce((sum, row) => sum + row[key], 0) : sale.domestic.components[key];
        return amount > 0 && <div key={key}><dt className="inline font-semibold">{key.toUpperCase()} </dt><dd className="inline">{money(amount)}</dd></div>;
      })}
      <div className="text-lg"><dt className="inline font-semibold">Total </dt><dd className="inline">{money(document.amount)}</dd></div>
    </dl>
    <p className="text-sm">For local demonstration only. Reverse charge does not apply to the supported example. This document carries no GSTN authentication.</p>
    <PrintDocument />
  </article>;
}
