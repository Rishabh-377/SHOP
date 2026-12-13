import Link from "next/link";
import { requireAdminPage } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { IdentityForm } from "@/components/IdentityForm";
import { FreshCredentials } from "@/components/admin/FreshCredentials";
import { saveClassification, saveDomesticSettings } from "./actions";

export default async function IndianSettingsPage() {
  await requireAdminPage("/admin/settings/india", "settings.write");
  const [settings, products] = await Promise.all([
    prisma.indianCommerceSettings.findUnique({ where: { id: "store" } }),
    prisma.product.findMany({ where: { currency: "inr" }, orderBy: { title: "asc" }, take: 150,
      select: { id: true, title: true, taxClassifications: { orderBy: { effectiveFrom: "desc" }, take: 1 } } }),
  ]);
  const template = {
    merchant: { legalName: "", tradeName: "", registration: "UNREGISTERED", gstin: "", supplierState: "",
      registeredAddress: "", dispatchAddress: "", dispatchState: "", priceMode: "INCLUSIVE",
      invoicePrefix: "SI", eInvoice: "REQUIRES_REVIEW" },
    shipping: { coverageReference: "", excludedPins: [], zones: [{
      name: "", state: "", priority: 1, pins: [], ranges: [], price: 0, freeAt: null, estimatedDays: [2, 5],
    }] },
  };
  return <main className="max-w-4xl space-y-7 p-5 sm:p-9">
    <Link href="/admin/settings" className="underline">Store settings</Link>
    <h1 className="text-3xl font-semibold">Indian commerce</h1>
    <p>Currency {settings ? "INR" : "USD"} · INR payment collection is unavailable.</p>
    <p>Use GST jurisdiction codes and enter charges and thresholds in paise. Verify each PIN or range against India Post and your delivery coverage. A valid GSTIN format does not verify registration.</p>
    <section className="space-y-4 rounded-xl border bg-white p-5">
      <h2 className="text-xl font-semibold">Business registration, tax and shipping zones</h2>
      <IdentityForm action={saveDomesticSettings} submit="Save Indian commerce settings">
        <label className="grid gap-2">Configuration JSON
          <textarea className="min-h-72 rounded border p-2 font-mono text-sm" name="configuration" required
            defaultValue={JSON.stringify(settings ? JSON.parse(settings.configuration) : template, null, 2)} />
        </label>
        {!settings && <label className="grid gap-2">Optional USD catalog cutover plan
          <textarea className="min-h-32 rounded border p-2 font-mono text-sm" name="cutover"
            placeholder='{"confirm":"REPRICE USD CATALOG IN INR","products":[],"disableCouponCodes":[]}' />
        </label>}
        <FreshCredentials />
      </IdentityForm>
    </section>
    <section className="space-y-4 rounded-xl border bg-white p-5">
      <h2 className="text-xl font-semibold">Product HSN and GST classifications</h2>
      <p>Record the source for each classification. Add a new effective date when treatment changes.</p>
      {products.length ? <IdentityForm action={saveClassification} submit="Add classification">
        <label className="grid gap-2">Product<select name="productId" required className="rounded border p-2">
          <option value="">Select a product</option>
          {products.map(product => <option key={product.id} value={product.id}>{product.title}{product.taxClassifications.length ? ` · latest entry ${product.taxClassifications[0].effectiveFrom}` : ""}</option>)}
        </select></label>
        <label className="grid gap-2">Classification JSON<textarea name="classification" required className="min-h-36 rounded border p-2 font-mono text-sm"
          defaultValue={JSON.stringify({ hsn: "", treatment: "TAXABLE", rateBps: null, effectiveFrom: "", authority: "" }, null, 2)} /></label>
        <FreshCredentials />
      </IdentityForm> : <p>Create an INR product to add its classification.</p>}
    </section>
  </main>;
}
