"use client";

import { useActionState } from "react";
import { updateProductDetails } from "@/app/admin/actions";

export function ProductEditForm({ product }: {
  product: { id: string; title: string; description: string; priceInCents: number; currency: string; imageUrl: string; updatedAt: Date };
}) {
  const [result, action, saving] = useActionState(updateProductDetails, null);
  return <form action={action} className="grid gap-5 rounded-xl border bg-white p-5">
    <input type="hidden" name="id" value={product.id} />
    <input type="hidden" name="currency" value={product.currency} />
    <input type="hidden" name="expectedPrice" value={product.priceInCents} />
    <input type="hidden" name="revision" value={product.updatedAt.toISOString()} />
    <label className="grid gap-2">Title<input name="title" required minLength={2} maxLength={150} defaultValue={product.title} className="rounded-lg border p-3" /></label>
    <label className="grid gap-2">Description<textarea name="description" required minLength={10} defaultValue={product.description} rows={5} className="rounded-lg border p-3" /></label>
    <label className="grid gap-2">Price ({product.currency.toUpperCase()})<input name="price" type="number" min="0.01" step="0.01" required defaultValue={(product.priceInCents / 100).toFixed(2)} className="rounded-lg border p-3" /></label>
    <label className="grid gap-2">Image<input name="imageUrl" required defaultValue={product.imageUrl} className="rounded-lg border p-3" /></label>
    <button disabled={saving} className="rounded-lg bg-slate-900 px-5 py-3 text-white">Save listing</button>
    {result?.error && <p role="alert">{result.error}</p>}
    {result?.success && <p role="status">Listing saved.</p>}
  </form>;
}
