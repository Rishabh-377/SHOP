import { assignProductCategory, saveCategory } from "@/app/admin/catalog-actions";
import { requireAdminPage } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

function CategoryForm({ id = "", name = "", description = "" }) {
  return <form action={saveCategory} className="flex flex-wrap gap-3 rounded-xl border bg-white p-4">
    <input type="hidden" name="id" value={id} />
    <label className="grid flex-1 gap-1">Name<input name="name" defaultValue={name} required maxLength={80} className="rounded-lg border p-2" /></label>
    <label className="grid flex-1 gap-1">Description<input name="description" defaultValue={description} maxLength={320} className="rounded-lg border p-2" /></label>
    <button className="self-end rounded-lg bg-slate-900 px-4 py-2 text-white">{id ? "Save category" : "Create category"}</button>
  </form>;
}

export default async function CategoriesPage({ searchParams }: { searchParams: Promise<{ result?: string }> }) {
  await requireAdminPage("/admin/categories", "categories.write");
  const { result } = await searchParams;
  const [categories, products] = await Promise.all([
    prisma.category.findMany({ orderBy: { name: "asc" } }),
    prisma.product.findMany({ orderBy: { title: "asc" }, select: { id: true, title: true } }),
  ]);
  return <main className="space-y-6 p-5 sm:p-9">
    <h1 className="text-3xl font-semibold">Categories</h1>
    {result && <p role="status">{result === "saved" ? "Changes saved." : "Could not save changes. Check for invalid or duplicate values."}</p>}
    <CategoryForm />
    {products.length > 0 && <form action={assignProductCategory} className="flex flex-wrap gap-3 rounded-xl border bg-white p-4">
      <label className="grid gap-1">Product<select name="productId" className="rounded-lg border p-2">{products.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
      <label className="grid gap-1">Category<select name="categoryId" className="rounded-lg border p-2"><option value="">Uncategorized</option>{categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <button className="self-end rounded-lg bg-slate-900 px-4 py-2 text-white">Assign category</button>
    </form>}
    {categories.map((item) => <CategoryForm key={item.id} id={item.id} name={item.name} description={item.description ?? ""} />)}
  </main>;
}
