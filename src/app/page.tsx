import { demoCategories, demoProducts } from "@/lib/public-demo/catalog";
import { bundledPublicDemo, publicDemoRequested } from "../../scripts/public-demo-config.cjs";
import { currentDemoSession } from "@/lib/public-demo/session";
import { demoProfile } from "@/lib/public-demo/branding";
import { Catalog } from "@/components/storefront/Catalog";
import type { Prisma } from "@/generated/prisma/client";
import { Editorial } from "@/components/storefront/Editorial";
import { publishedStorefront } from "@/lib/storefront-brand";
import { prisma } from "@/lib/prisma";
import { getCatalogCurrency, getPublicStore } from "@/lib/merchant-settings";

export const dynamic = "force-dynamic";

export default async function HomePage({ searchParams }: {
  searchParams: Promise<{ category?: string; sort?: string; q?: string; collection?: string }>;
}) {
  const params = await searchParams;
  const category = typeof params.category === "string" ? params.category : "";
  const sort = typeof params.sort === "string" ? params.sort : "";
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const collection = params.collection === "featured" ? "featured" : "";
  const where: Prisma.ProductWhereInput = {
    isActive: true, currency: await getCatalogCurrency(),
    ...(category ? { category: { slug: category } } : {}),
    ...(collection ? { isFeatured: true } : {}),
    ...(query ? { OR: [{ title: { contains: query } }, { description: { contains: query } }] } : {}),
  };
  const orderBy: Prisma.ProductOrderByWithRelationInput[] =
    sort === "price_asc" ? [{ priceInCents: "asc" }, { id: "asc" }]
      : sort === "price_desc" ? [{ priceInCents: "desc" }, { id: "asc" }]
      : sort === "newest" ? [{ createdAt: "desc" }, { id: "asc" }]
      : [{ isFeatured: "desc" }, { createdAt: "desc" }, { id: "asc" }];
  const [categories, products, storeBrand, profile] = await Promise.all([
    bundledPublicDemo() ? demoCategories : prisma.category.findMany({ orderBy: { name: "asc" }, select: { name: true, slug: true } }),
    bundledPublicDemo() ? demoProducts({ category, sort, query, collection }) : prisma.product.findMany({ omit: { reservedCount: true }, where, orderBy, include: { category: true } }),
    getPublicStore(), publishedStorefront(),
  ]);
  const effectiveProfile = publicDemoRequested() ? demoProfile(profile, (await currentDemoSession())?.brand) : profile;
  const isFiltered = !!(category || query || collection || sort);

  const featured = products.filter(product => product.isFeatured &&
    (!effectiveProfile.collection.category || product.category?.slug === effectiveProfile.collection.category));
  return (
    <main id="content">
      {!isFiltered && <Editorial profile={effectiveProfile} products={featured} demo={storeBrand.demo} />}
      <Catalog categories={categories} products={products} category={category} sort={sort} query={query}
        collection={collection} accents={effectiveProfile.motion.accents} pointer={effectiveProfile.motion.pointer} />
    </main>
  );
}
