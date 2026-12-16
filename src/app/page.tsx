import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { Search } from "lucide-react";
import { Editorial } from "@/components/storefront/Editorial";
import { MotionScene } from "@/components/motion/MotionScene";
import { publishedStorefront } from "@/lib/storefront-brand";
import { ProductCard } from "@/components/ProductCard";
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
    prisma.category.findMany({ orderBy: { name: "asc" }, select: { name: true, slug: true } }),
    prisma.product.findMany({ omit: { reservedCount: true }, where, orderBy, include: { category: true } }),
    getPublicStore(), publishedStorefront(),
  ]);
  const filters = (updates: Record<string, string>) => {
    const search = new URLSearchParams({ category, q: query, sort, collection, ...updates });
    for (const key of ["category", "q", "sort", "collection"]) if (!search.get(key)) search.delete(key);
    return `/?${search.toString()}#catalog`;
  };
  const isFiltered = !!(category || query || collection || sort);

  const featured = products.filter(product => product.isFeatured &&
    (!profile.collection.category || product.category?.slug === profile.collection.category));
  return (
    <main id="content" className="shop-page-enter">
      {!isFiltered && <Editorial profile={profile} products={featured} demo={storeBrand.demo} />}
      <MotionScene className="shop-catalog" reduced={isFiltered}>
        <section id="catalog" className="mx-auto max-w-[1660px] scroll-mt-24">
        <div className="flex flex-wrap items-end justify-between gap-5 border-b pb-5">
          <div>
            {isFiltered ? <h1 className="shop-catalog-title">Shop the collection</h1> :
              <h2 className="shop-catalog-title">Shop the collection</h2>}
          </div>
          <form action="/" className="flex w-full max-w-sm items-center gap-2 rounded-full border border-current bg-white pl-4 pr-1">
            {category && <input type="hidden" name="category" value={category} />}
            <label htmlFor="catalog-query" className="sr-only">Search products</label>
            <Search className="size-4 shrink-0" aria-hidden />
            <input id="catalog-query" name="q" defaultValue={query} placeholder="Find something useful" maxLength={80} className="min-w-0 flex-1 bg-transparent py-2.5" />
            <button className="rounded-full bg-[var(--shop-muted)] px-4 py-2 text-sm font-medium">Search</button>
          </form>
        </div>
        <nav aria-label="Product categories" className="flex flex-wrap gap-2 py-5">
          <Link aria-current={!category ? "page" : undefined} className={!category ? "shop-filter shop-filter-active" : "shop-filter"} href={filters({ category: "" })}>All products</Link>
          {categories.map((item) => <Link key={item.slug} aria-current={category === item.slug ? "page" : undefined} href={filters({ category: item.slug })}
            className={category === item.slug ? "shop-filter shop-filter-active" : "shop-filter"}>{item.name}</Link>)}
        </nav>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 text-sm">
          <p>{products.length} {products.length === 1 ? "product" : "products"}{query && ` matching “${query}”`}</p>
          <div aria-label="Catalog sorting" className="flex flex-wrap gap-x-4 gap-y-2">
            <Link className={!sort && !collection ? "underline font-semibold" : ""} href={filters({ sort: "", collection: "" })}>All</Link>
            <Link className={collection ? "underline font-semibold" : ""} href={filters({ collection: "featured", sort: "" })}>Featured</Link>
            <Link className={sort === "newest" ? "underline font-semibold" : ""} href={filters({ sort: "newest", collection: "" })}>New arrivals</Link>
            <Link className={sort === "price_asc" ? "underline font-semibold" : ""} href={filters({ sort: "price_asc" })}>Price: low to high</Link>
            <Link className={sort === "price_desc" ? "underline font-semibold" : ""} href={filters({ sort: "price_desc" })}>Price: high to low</Link>
          </div>
        </div>
        {products.length === 0 ? <div className="rounded-2xl border bg-white p-12 text-center">
          <p>No products match those filters.</p><Link href="/#catalog" className="mt-3 inline-block underline">Reset filters</Link>
        </div> : <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4">
          {products.map((product, index) => <div key={product.id} data-reveal={index < 12 ? "" : undefined}><ProductCard product={product} /></div>)}
        </div>}
        </section>
      </MotionScene>
    </main>
  );
}
