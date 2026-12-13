import Image from "next/image";
import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { ArrowDownRight, ArrowRight, Search } from "lucide-react";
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
  const [categories, products, storeBrand] = await Promise.all([
    prisma.category.findMany({ orderBy: { name: "asc" }, select: { name: true, slug: true } }),
    prisma.product.findMany({ omit: { reservedCount: true }, where, orderBy, include: { category: true } }),
    getPublicStore(),
  ]);
  const filters = (updates: Record<string, string>) => {
    const search = new URLSearchParams({ category, q: query, sort, collection, ...updates });
    for (const key of ["category", "q", "sort", "collection"]) if (!search.get(key)) search.delete(key);
    return `/?${search.toString()}#catalog`;
  };
  const isFiltered = !!(category || query || collection || sort);

  return (
    <main className="bg-[#faf8f3] text-[#252a21]">
      {!isFiltered && <section className="mx-auto max-w-[1440px] px-5 pb-9 pt-6 sm:px-8 lg:px-12">
        <div className="grid overflow-hidden rounded-[1.4rem] bg-[#e9eadf] lg:grid-cols-[.93fr_1.07fr]">
          <div className="flex flex-col items-start justify-center gap-6 px-7 py-11 sm:px-12 lg:py-16">
            <p className="text-xs font-semibold uppercase tracking-[.24em] text-[#4b5947]">The essentials edit</p>
            <h1 className="shop-display max-w-xl text-[clamp(3rem,6vw,6.2rem)] leading-[.93] tracking-[-.06em]">{storeBrand.headline}</h1>
            <p className="max-w-sm leading-relaxed text-[#535a4e]">{storeBrand.description}</p>
            <Link href="#catalog" className="inline-flex items-center gap-5 rounded-full bg-[#253f32] px-6 py-3 text-sm font-semibold text-white hover:bg-[#345646]">
              Explore the collection <ArrowDownRight className="size-4" aria-hidden />
            </Link>
          </div>
          <div className="relative aspect-[5/3] min-h-56 lg:aspect-auto">
            <Image src="/demo/hero.webp" alt="Canvas backpack, headphones, and kettle arranged on sunlit limestone" fill preload
              sizes="(min-width: 1024px) 54vw, 100vw" className="object-cover" />
          </div>
        </div>
      </section>}

      <section id="catalog" className="mx-auto max-w-[1440px] scroll-mt-28 px-5 pb-20 pt-5 sm:px-8 lg:px-12">
        <div className="flex flex-wrap items-end justify-between gap-5 border-b border-[#dbdfd2] pb-5">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-[.2em] text-[#53644d]">The storefront</p>
            <h2 className="shop-display text-4xl tracking-tight sm:text-5xl">Shop the collection</h2>
          </div>
          <form action="/" className="flex w-full max-w-sm items-center gap-2 rounded-full border border-[#aab7a2] bg-white pl-4 pr-1">
            {category && <input type="hidden" name="category" value={category} />}
            <label htmlFor="catalog-query" className="sr-only">Search products</label>
            <Search className="size-4 shrink-0" aria-hidden />
            <input id="catalog-query" name="q" defaultValue={query} placeholder="Find something useful" maxLength={80} className="min-w-0 flex-1 bg-transparent py-2.5" />
            <button className="rounded-full bg-[#e9eadf] px-4 py-2 text-sm font-medium">Search</button>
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
          {products.map((product) => <ProductCard key={product.id} product={product} />)}
        </div>}
      </section>
      <footer className="border-t border-[#dbdfd2] bg-[#e9eadf]">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-5 py-9 sm:px-8 lg:px-12">
          <p className="shop-display text-2xl">{storeBrand.name}</p>
          <div className="flex gap-5 text-sm">
            <Link className="underline underline-offset-4" href="/faq">Store information</Link>
            <Link className="inline-flex items-center gap-2 underline underline-offset-4" href="/contact">Support <ArrowRight className="size-4" aria-hidden /></Link>
          </div>
        </div>
      </footer>
    </main>
  );
}
