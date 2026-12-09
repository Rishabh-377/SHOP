import { getMerchantSettings } from "@/lib/merchant-settings";
import Link from "next/link";
import { requireAdminPage } from "@/lib/auth";
import { lowStockWhere } from "@/lib/inventory-queries";
import { prisma } from "@/lib/prisma";

export default async function InventoryPage({ searchParams }: { searchParams: Promise<{ after?: string }> }) {
  await requireAdminPage("/admin/inventory", "inventory.read");
  const { lowStockDefault } = await getMerchantSettings();
  const { after } = await searchParams;
  const cursor = typeof after === "string" && /^[\w:-]{1,155}$/.test(after) ? after : undefined;
  const [low, empty, page] = await Promise.all([
    prisma.product.count({ where: lowStockWhere(lowStockDefault) }),
    prisma.product.count({ where: { isActive: true, inventoryCount: 0 } }),
    prisma.inventoryMovement.findMany({ take: 41, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}), include: { product: { select: { title: true, sku: true } } } }),
  ]);
  return <main className="space-y-5 p-5 sm:p-9">
    <h1 className="text-3xl font-semibold">Inventory</h1>
    <nav className="flex flex-wrap gap-4">
      <Link className="underline" href="/admin/products?filter=low">{low} low-stock products</Link>
      <Link className="underline" href="/admin/products?filter=empty">{empty} out of stock</Link>
    </nav>
    <h2 className="text-xl font-semibold">Movement history</h2>
    {!page.length && <p>No inventory movements recorded.</p>}
    <div className="overflow-x-auto"><table className="w-full text-left text-sm">
      <thead><tr>{["Product", "Movement", "Available change", "Reserved change", "Reason", "Recorded"]
        .map(label => <th className="p-2" scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{page.slice(0, 40).map(row => <tr key={row.id} className="border-t">
        <td className="p-2">{row.product.title}{row.product.sku && ` · ${row.product.sku}`}</td><td className="p-2">{row.type.toLowerCase()}</td>
        <td className="p-2">{row.availableDelta}</td><td className="p-2">{row.reservedDelta}</td>
        <td className="p-2">{row.reason}</td><td className="p-2">{row.createdAt.toISOString().slice(0, 10)}</td>
      </tr>)}</tbody>
    </table></div>
    {page[40] && <Link className="underline" href={`?after=${encodeURIComponent(page[39].id)}`}>Next page</Link>}
  </main>;
}
