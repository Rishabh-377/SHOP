import { Search } from "lucide-react";
import { MotionScene } from "@/components/motion/MotionScene";
import { ProductCard } from "@/components/ProductCard";
import { StorefrontLink } from "./StorefrontLink";
import type { ReactNode } from "react";

export function Catalog({ categories, products, category = "", sort = "", query = "", collection = "", preview = false,
  reduced = false, accents = true, pointer = true }: {
  categories: { name: string; slug: string }[];
  products: Parameters<typeof ProductCard>[0]["product"][];
  category?: string; sort?: string; query?: string; collection?: string; preview?: boolean; reduced?: boolean; accents?: boolean; pointer?: boolean;
}) {
  const filters = (updates: Record<string, string>) => {
    const search = new URLSearchParams({ category, q: query, sort, collection, ...updates });
    for (const key of ["category", "q", "sort", "collection"]) if (!search.get(key)) search.delete(key);
    return `/?${search.toString()}#catalog`;
  };
  const isFiltered = !!(category || query || collection || sort);
  function SearchLayout({ children, className }: { children: ReactNode; className: string }) {
    return preview ? <div className={className}>{children}</div> : <form action="/" className={className}>{children}</form>;
  }

  return (
    <MotionScene className="shop-catalog" reduced={reduced} pointer={pointer}>
        <section id="catalog" className="mx-auto max-w-[1660px] scroll-mt-24">
        <div className="flex flex-wrap items-end justify-between gap-5 border-b pb-5">
          <div>
            {isFiltered ? <h1 className="shop-catalog-title">Shop the collection</h1> :
              <h2 className="shop-catalog-title" data-type-reveal={accents ? "" : undefined}>Shop the collection</h2>}
          </div>
          <SearchLayout className="flex w-full max-w-sm items-center gap-2 rounded-full border border-current bg-white pl-4 pr-1">
            {category && <input type="hidden" name="category" value={category} />}
            <label htmlFor="catalog-query" className="sr-only">Search products</label>
            <Search className="size-4 shrink-0" aria-hidden />
            <input disabled={preview} id="catalog-query" name="q" defaultValue={query} placeholder="Find something useful" maxLength={80} className="min-w-0 flex-1 bg-transparent py-2.5" />
            <button type="submit" disabled={preview} className="rounded-full bg-[var(--shop-muted)] px-4 py-2 text-sm font-medium">Search</button>
          </SearchLayout>
        </div>
        <nav aria-label="Product categories" className="flex flex-wrap gap-2 py-5">
          <StorefrontLink preview={preview} aria-current={!category ? "page" : undefined} className={!category ? "shop-filter shop-filter-active" : "shop-filter"} href={filters({ category: "" })}>All products</StorefrontLink>
          {categories.map((item) => <StorefrontLink preview={preview} key={item.slug} aria-current={category === item.slug ? "page" : undefined} href={filters({ category: item.slug })}
            className={category === item.slug ? "shop-filter shop-filter-active" : "shop-filter"}>{item.name}</StorefrontLink>)}
        </nav>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 text-sm">
          <p>{products.length} {products.length === 1 ? "product" : "products"}{query && ` matching “${query}”`}</p>
          <div aria-label="Catalog sorting" className="flex flex-wrap gap-x-4 gap-y-2">
            <StorefrontLink preview={preview} className={!sort && !collection ? "underline font-semibold" : ""} href={filters({ sort: "", collection: "" })}>All</StorefrontLink>
            <StorefrontLink preview={preview} className={collection ? "underline font-semibold" : ""} href={filters({ collection: "featured", sort: "" })}>Featured</StorefrontLink>
            <StorefrontLink preview={preview} className={sort === "newest" ? "underline font-semibold" : ""} href={filters({ sort: "newest", collection: "" })}>New arrivals</StorefrontLink>
            <StorefrontLink preview={preview} className={sort === "price_asc" ? "underline font-semibold" : ""} href={filters({ sort: "price_asc" })}>Price: low to high</StorefrontLink>
            <StorefrontLink preview={preview} className={sort === "price_desc" ? "underline font-semibold" : ""} href={filters({ sort: "price_desc" })}>Price: high to low</StorefrontLink>
          </div>
        </div>
        {products.length === 0 ? <div className="rounded-2xl border bg-white p-12 text-center">
          <p>No products match those filters.</p><StorefrontLink preview={preview} href="/#catalog" className="mt-3 inline-block underline">Reset filters</StorefrontLink>
        </div> : <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4">
          {products.map((product, index) => <div key={product.id} data-reveal={accents && !isFiltered && index < 16 ? "" : undefined}><ProductCard product={product} preview={preview} /></div>)}
        </div>}
        </section>
      </MotionScene>
  );
}
