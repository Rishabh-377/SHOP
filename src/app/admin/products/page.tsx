import { getMerchantSettings } from "@/lib/merchant-settings";
import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { lowStockWhere } from "@/lib/inventory-queries";
import { saveLowStockThreshold, setBulkProductStatus } from "./inventory-actions";
import { updateInventoryOnHand } from "@/app/admin/actions";
import { requireAdminPage } from "@/lib/auth";
import Image from "next/image";
import { catalogImage } from "@/lib/catalog-images";
import { prisma } from "@/lib/prisma";
import { formatMoney } from "@/lib/money";
import { CreateProductModal } from "@/components/admin/CreateProductModal";
import { ProductRowActions } from "@/components/admin/ProductRowActions";
import { Package, AlertCircle, CheckCircle2, Archive } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function AdminProductsPage({ searchParams }: { searchParams: Promise<{ stock?: string; bulk?: string; filter?: string; q?: string;
  category?: string; sort?: string; after?: string }> }) {
  const staff = await requireAdminPage("/admin/products", "products.read");
  const { lowStockDefault } = await getMerchantSettings();
  const { stock, bulk, filter, q, category, sort, after } = await searchParams;
  const write = staff.permissions.includes("products.write");
  const inventory = staff.permissions.includes("inventory.write");
  const query = typeof q === "string" ? q.trim().slice(0, 80) : "";
  const slug = typeof category === "string" && /^[\w-]{1,100}$/.test(category) ? category : "";
  const cursor = typeof after === "string" && /^[\w-]{1,128}$/.test(after) ? after : undefined;
  const orderBy: Prisma.ProductOrderByWithRelationInput[] = sort === "price-low" ? [{ currency: "asc" }, { priceInCents: "asc" }, { id: "asc" }] :
    sort === "price-high" ? [{ currency: "asc" }, { priceInCents: "desc" }, { id: "desc" }] : [{ createdAt: "desc" }, { id: "desc" }];
  const filters: Prisma.ProductWhereInput[] = [];
  if (query) filters.push({ OR: [{ title: { contains: query } }, { sku: { contains: query } }] });
  if (slug) filters.push({ category: { slug } });
  if (filter === "low") filters.push(lowStockWhere(lowStockDefault));
  if (filter === "empty") filters.push({ isActive: true, inventoryCount: 0 });
  if (filter === "inactive") filters.push({ isActive: false });
  if (filter === "active") filters.push({ isActive: true });
  const [page, categories] = await Promise.all([
    prisma.product.findMany({ where: { AND: filters }, orderBy, take: 26, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) }),
    prisma.category.findMany({ select: { slug: true, name: true }, orderBy: { name: "asc" }, take: 150 }),
  ]);
  const india = await prisma.indianCommerceSettings.findUnique({ where: { id: "store" }, select: { id: true } });
  const products = page.slice(0, 25);

  return (
    <div className="p-6 sm:p-10 space-y-8">
      {stock && <p role="status">{stock === "updated" ? "Stock updated." : "Stock changed or the requested total is below the reserved quantity."}</p>}

      {bulk && <p role="status">{bulk === "updated" ? "Bulk status updated." : "Select listings and confirm the bulk action."}</p>}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
            Catalog & Inventory Management
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Manage live listings, adjust pricing, update inventory, and control archive visibility.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {staff.permissions.includes("exports.read") && <a className="underline" href="/api/admin/exports?type=products">Export products</a>}
          {staff.permissions.includes("exports.read") && staff.permissions.includes("inventory.read") && <a className="underline" href="/api/admin/exports?type=inventory">Export inventory</a>}
          {write && <Link className="underline" href="/admin/products/import">Import catalog</Link>}
          {write && <CreateProductModal currency={india ? "inr" : "usd"} />}
        </div>
      </div>

      <form className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">Search products<input className="rounded-lg border p-2" name="q" defaultValue={query} maxLength={80} /></label>
        <label className="grid gap-1 text-sm">Inventory<select className="rounded-lg border p-2" name="filter" defaultValue={filter ?? ""}>
          <option value="">All products</option><option value="low">Low stock</option><option value="empty">Out of stock</option><option value="inactive">Archived</option><option value="active">Active</option>
        </select></label>
        <label className="grid gap-1 text-sm">Category<select name="category" className="rounded border p-2" defaultValue={slug}>
          <option value="">All categories</option>{categories.map(item => <option value={item.slug} key={item.slug}>{item.name}</option>)}
        </select></label>
        <label className="grid gap-1 text-sm">Sort<select name="sort" className="rounded border p-2" defaultValue={sort ?? ""}>
          <option value="">Newest</option><option value="price-low">Price ascending</option><option value="price-high">Price descending</option>
        </select></label>
        <button className="rounded-lg bg-slate-900 px-4 py-2 text-white">Filter</button>
      </form>
      {write && !!products.length && <form id="bulk-products" action={setBulkProductStatus} className="flex flex-wrap items-center gap-3">
        <label>Selected listings <select className="rounded border p-2" name="status"><option value="archive">Archive</option><option value="activate">Activate</option></select></label>
        <label><input type="checkbox" name="confirm" value="yes" required /> Confirm bulk change</label>
        <button className="underline">Apply bulk status</button>
      </form>}
      <div className="rounded-2xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
        {products.length === 0 ? (
          <div className="p-12 text-center">
            <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center mx-auto text-slate-400 mb-3">
              <Package className="w-6 h-6" />
            </div>
            <h3 className="text-base font-semibold text-slate-900">No products in catalog</h3>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              Add your first product to populate your storefront.
            </p>

          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-600">
              <thead className="bg-slate-50 text-xs uppercase font-semibold text-slate-500 border-b border-slate-200/80">
                <tr>
                  <th scope="col" className="px-6 py-4">Product</th>
                  <th scope="col" className="px-6 py-4">Price</th>
                  <th scope="col" className="px-6 py-4">Inventory Level</th>
                  <th scope="col" className="px-6 py-4">Status</th>
                  <th scope="col" className="px-6 py-4">Created</th>
                  <th scope="col" className="px-6 py-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {products.map((product) => {
                  const isOutOfStock = product.inventoryCount <= 0;
                  const isLowStock = product.inventoryCount > 0 && product.inventoryCount <= (product.lowStockThreshold ?? lowStockDefault);

                  return (
                    <tr
                      key={product.id}
                      className={`hover:bg-slate-50/60 transition-colors ${
                        !product.isActive ? "bg-slate-50/40 opacity-70" : ""
                      }`}
                    >
                      {/* Product Thumbnail & Title */}
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3.5">
                          {write && <input type="checkbox" form="bulk-products" name="productId" value={product.id} aria-label={`Select ${product.title}`} />}
                          <div className="relative h-12 w-12 rounded-xl bg-slate-100 overflow-hidden border border-slate-200/60 flex-shrink-0">
                            <Image
                              src={catalogImage(product.slug, product.imageUrl)}
                              alt={product.title}
                              fill
                              sizes="48px"
                              className="object-cover object-center"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate max-w-xs">
                              {product.title}
                            </div>
                            <div className="text-xs text-slate-400 font-mono">
                              /{product.slug}{product.sku && ` · ${product.sku}`}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Price */}
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span className="font-bold text-slate-900">
                          {formatMoney(product.priceInCents, product.currency ?? "usd")}
                        </span>
                      </td>

                      {/* Stock Level */}
                      <td className="px-6 py-4 whitespace-nowrap">
                        {isOutOfStock ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-red-50 text-red-700 border border-red-200">
                            <AlertCircle className="w-3.5 h-3.5" />
                            <span>Out of Stock (0)</span>
                          </span>
                        ) : isLowStock ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                            <AlertCircle className="w-3.5 h-3.5" />
                            <span>Low Stock ({product.inventoryCount})</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            {product.inventoryCount} in stock
                          </span>
                        )}
                        <p className="mt-1 text-xs text-slate-600">
                          {product.inventoryCount + product.reservedCount} on hand · {product.reservedCount} reserved
                        </p>
                        {inventory && <form action={updateInventoryOnHand} className="mt-1 flex items-center gap-2 text-xs">
                          <input type="hidden" name="productId" value={product.id} />
                          <input type="hidden" name="expected" value={product.inventoryCount + product.reservedCount} />
                          <input className="w-20 rounded border px-1" name="onHand" type="number"
                            min={product.reservedCount} max={2147483647} required aria-label={`On hand for ${product.title}`}
                            defaultValue={product.inventoryCount + product.reservedCount} />
                          <input name="reason" className="w-28 rounded border px-1" aria-label={`Stock reason for ${product.title}`} maxLength={180} placeholder="Reason" />
                          <button type="submit" className="underline">Update stock</button>
                        </form>}
                        {inventory && <form action={saveLowStockThreshold} className="mt-1 flex items-center gap-2 text-xs">
                          <input type="hidden" name="productId" value={product.id} />
                          <input className="w-20 rounded border px-1" type="number" name="threshold" min={0} max={999999}
                            defaultValue={product.lowStockThreshold ?? undefined} placeholder={String(lowStockDefault)} aria-label={`Low-stock threshold for ${product.title}`} />
                          <button className="underline">Save threshold</button>
                        </form>}
                      </td>

                      {/* Status */}
                      <td className="px-6 py-4 whitespace-nowrap">
                        {product.isActive ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Active</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400">
                            <Archive className="w-3.5 h-3.5" />
                            <span>Archived</span>
                          </span>
                        )}
                      </td>

                      {/* Created Date */}
                      <td className="px-6 py-4 whitespace-nowrap text-xs text-slate-400">
                        {new Date(product.createdAt).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </td>

                      {/* Actions */}
                      <td className="px-6 py-4 whitespace-nowrap text-right">
                        {write && <><Link href={`/admin/products/${product.id}`} className="mr-2 text-sm underline" aria-label={`Edit ${product.title}`}>Edit</Link>
                        <ProductRowActions
                          productId={product.id}
                          productTitle={product.title}
                          isActive={product.isActive}
                        /></>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {page[25] && <Link className="underline" href={`?${new URLSearchParams({
        after: products[24].id, q: query, category: slug, filter: filter ?? "", sort: sort ?? "",
      })}`}>Next page</Link>}
    </div>
  );
}
