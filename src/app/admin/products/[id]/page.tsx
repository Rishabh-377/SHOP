import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdminPage } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ProductEditForm } from "./ProductEditForm";

export default async function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireAdminPage(`/admin/products/${encodeURIComponent(id)}`, "products.write");
  const product = await prisma.product.findUnique({
    where: { id }, select: { id: true, title: true, description: true, priceInCents: true, currency: true, imageUrl: true, updatedAt: true },
  });
  if (!product) notFound();
  return <main className="mx-auto w-full max-w-3xl space-y-5 p-5 sm:p-9">
    <Link href="/admin/products" className="underline">Back to products</Link>
    <h1 className="text-3xl font-semibold">Edit listing</h1>
    <p>Use the products list to adjust inventory independently.</p>
    <ProductEditForm product={product} />
  </main>;
}
