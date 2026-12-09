import { requireAdminPage } from "@/lib/auth";
import { catalogColumns } from "@/lib/catalog-import";
import { encodeCsv } from "@/lib/csv";
import { CatalogImportForm } from "./CatalogImportForm";

export default async function CatalogImportPage() {
  await requireAdminPage("/admin/products/import", "products.write");
  const template = encodeCsv([catalogColumns, ["SKU-001", "example-item", "Example item", "Example description", 1900, 5, "", "", true]]);
  return <main className="mx-auto w-full max-w-2xl space-y-4 p-5 sm:p-9">
    <h1 className="text-3xl font-semibold">Import catalog</h1>
    <a download="shop-catalog-template.csv" className="underline" href={`data:text/csv;charset=utf-8,${encodeURIComponent(template)}`}>Download CSV template</a>
    <p>Use up to 100 rows. Updates require a matching SKU and slug and preserve stock. Images use local asset paths.</p>
    <CatalogImportForm />
  </main>;
}
