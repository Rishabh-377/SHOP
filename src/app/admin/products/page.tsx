import Link from "next/link";
import { updateInventoryOnHand } from "@/app/admin/actions";
import { requireAdminPage } from "@/lib/auth";
import Image from "next/image";
import { catalogImage } from "@/lib/catalog-images";
import { prisma } from "@/lib/prisma";
import { formatPrice } from "@/lib/utils";
import { CreateProductModal } from "@/components/admin/CreateProductModal";
import { ProductRowActions } from "@/components/admin/ProductRowActions";
import { Package, AlertCircle, CheckCircle2, Archive } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function AdminProductsPage({ searchParams }: { searchParams: Promise<{ stock?: string; filter?: string; q?: string }> }) {
  const staff = await requireAdminPage("/admin/products", "products.read");
  const { stock, filter, q } = await searchParams;
  const query = typeof q === "string" ? q.trim().slice(0, 80) : "";
  const products = await prisma.product.findMany({
    where: {
      ...(query ? { title: { contains: query } } : {}),
      ...(filter === "low" ? { isActive: true, inventoryCount: { gt: 0, lte: 5 } } : {}),
      ...(filter === "empty" ? { isActive: true, inventoryCount: 0 } : {}),
      ...(filter === "inactive" ? { isActive: false } : {}),
    },
    orderBy: {
      createdAt: "desc",
    },
  });

  return (
    <div className="p-6 sm:p-10 space-y-8">
      {stock && <p role="status">{stock === "updated" ? "Stock updated." : "Stock changed or the requested total is below the reserved quantity."}</p>}

      {/* Header with Title & Add Product Action */}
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
          {staff.permissions.includes("products.write") && <CreateProductModal />}
        </div>
      </div>

      <form className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">Search products<input className="rounded-lg border p-2" name="q" defaultValue={query} maxLength={80} /></label>
        <label className="grid gap-1 text-sm">Inventory<select className="rounded-lg border p-2" name="filter" defaultValue={filter ?? ""}>
          <option value="">All products</option><option value="low">Low stock</option><option value="empty">Out of stock</option><option value="inactive">Inactive</option>
        </select></label>
        <button className="rounded-lg bg-slate-900 px-4 py-2 text-white">Filter</button>
      </form>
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
            <div className="flex flex-wrap items-center gap-3">
          {staff.permissions.includes("exports.read") && <a className="underline" href="/api/admin/exports?type=products">Export products</a>}
          {staff.permissions.includes("exports.read") && staff.permissions.includes("inventory.read") && <a className="underline" href="/api/admin/exports?type=inventory">Export inventory</a>}
          {staff.permissions.includes("products.write") && <CreateProductModal />}
        </div>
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
                  const isLowStock = product.inventoryCount > 0 && product.inventoryCount <= 5;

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
                              /{product.slug}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Price */}
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span className="font-bold text-slate-900">
                          {formatPrice(product.priceInCents)}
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
                        <form action={updateInventoryOnHand} className="mt-1 flex items-center gap-2 text-xs">
                          <input type="hidden" name="productId" value={product.id} />
                          <input className="w-20 rounded border px-1" name="onHand" type="number"
                            min={product.reservedCount} max={2147483647} required aria-label={`On hand for ${product.title}`}
                            defaultValue={product.inventoryCount + product.reservedCount} />
                          <button type="submit" className="underline">Update stock</button>
                        </form>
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
                        <Link href={`/admin/products/${product.id}`} className="mr-2 text-sm underline" aria-label={`Edit ${product.title}`}>Edit</Link>
                        <ProductRowActions
                          productId={product.id}
                          productTitle={product.title}
                          isActive={product.isActive}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
