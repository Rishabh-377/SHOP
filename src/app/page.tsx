import { ProductCard } from "@/components/ProductCard";
import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { ShieldCheck, Truck, RotateCcw, Sparkles } from "lucide-react";

export const dynamic = "force-dynamic";

interface HomePageProps {
  searchParams: Promise<{ category?: string; sort?: string }>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const { category: selectedCategorySlug, sort: sortOption } = await searchParams;

  // 1. Fetch categories for tabbed discovery
  const categories = await prisma.category.findMany({
    orderBy: { name: "asc" },
  });

  // 2. Build Query Filters
  let orderByCondition: any = { createdAt: "desc" };
  if (sortOption === "price_asc") {
    orderByCondition = { priceInCents: "asc" };
  } else if (sortOption === "price_desc") {
    orderByCondition = { priceInCents: "desc" };
  }

  const whereCondition: any = { isActive: true };
  if (selectedCategorySlug) {
    whereCondition.category = { slug: selectedCategorySlug };
  }

  // 3. Fetch Products
  const products = await prisma.product.findMany({
    omit: { reservedCount: true },
    where: whereCondition,
    orderBy: orderByCondition,
    include: {
      category: true,
    },
  });

  return (
    <main className="min-h-screen bg-slate-50">
      {/* Hero Section */}
      <section className="border-b border-slate-200/80 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-20 text-center space-y-4">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 border border-indigo-100 px-3.5 py-1 text-xs font-bold text-indigo-700 shadow-sm">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Autumn / Winter 2026 Collection</span>
          </div>
          <h1 className="text-4xl sm:text-6xl font-extrabold tracking-tight text-slate-900 max-w-3xl mx-auto leading-tight">
            Precision Goods for the Modern Daily Routine.
          </h1>
          <p className="text-base sm:text-lg text-slate-600 max-w-2xl mx-auto">
            Engineered everyday essentials, tactile workspace instruments, and handcrafted Italian leather goods.
          </p>
        </div>
      </section>

      {/* Discovery & Filtering Workspace */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
        {/* Category Tabs & Sorting Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200">
          {/* Categories Pill Nav */}
          <div className="flex items-center gap-2 overflow-x-auto pb-2 md:pb-0 no-scrollbar">
            <Link
              href="/"
              className={`rounded-full px-4 py-2 text-xs font-bold whitespace-nowrap transition-all ${
                !selectedCategorySlug
                  ? "bg-slate-900 text-white shadow-sm"
                  : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
              }`}
            >
              All Essentials
            </Link>
            {categories.map((cat) => (
              <Link
                key={cat.id}
                href={`/?category=${cat.slug}${sortOption ? `&sort=${sortOption}` : ""}`}
                className={`rounded-full px-4 py-2 text-xs font-bold whitespace-nowrap transition-all ${
                  selectedCategorySlug === cat.slug
                    ? "bg-slate-900 text-white shadow-sm"
                    : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
                }`}
              >
                {cat.name}
              </Link>
            ))}
          </div>

          {/* Product Count & Sort Links */}
          <div className="flex items-center justify-between sm:justify-end gap-3 text-xs text-slate-500">
            <span className="font-semibold">{products.length} Products</span>
            <span className="text-slate-300">|</span>
            <div className="flex items-center gap-2">
              <Link
                href={`/?${selectedCategorySlug ? `category=${selectedCategorySlug}&` : ""}sort=featured`}
                className={`hover:text-slate-900 ${!sortOption || sortOption === "featured" ? "font-bold text-slate-900 underline underline-offset-4" : ""}`}
              >
                Featured
              </Link>
              <Link
                href={`/?${selectedCategorySlug ? `category=${selectedCategorySlug}&` : ""}sort=price_asc`}
                className={`hover:text-slate-900 ${sortOption === "price_asc" ? "font-bold text-slate-900 underline underline-offset-4" : ""}`}
              >
                Price: Low to High
              </Link>
              <Link
                href={`/?${selectedCategorySlug ? `category=${selectedCategorySlug}&` : ""}sort=price_desc`}
                className={`hover:text-slate-900 ${sortOption === "price_desc" ? "font-bold text-slate-900 underline underline-offset-4" : ""}`}
              >
                Price: High to Low
              </Link>
            </div>
          </div>
        </div>

        {/* Product Catalog Grid */}
        {products.length === 0 ? (
          <div className="py-20 text-center text-slate-500 rounded-3xl bg-white border border-slate-200 p-8 space-y-3">
            <p className="text-base font-semibold text-slate-900">No products found in this category.</p>
            <Link
              href="/"
              className="inline-flex rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Reset Filters
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3">
            {products.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}

        {/* Value Proposition Trust Banner */}
        <section className="mt-16 rounded-3xl bg-white border border-slate-200/80 p-8 sm:p-12">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 text-center sm:text-left">
            <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4">
              <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center flex-shrink-0">
                <Truck className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Complimentary Worldwide Shipping</h3>
                <p className="text-xs text-slate-500 mt-1">Dispatched tracked via carbon-neutral express carriers within 24 hours.</p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center flex-shrink-0">
                <RotateCcw className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">30-Day Guaranteed Returns</h3>
                <p className="text-xs text-slate-500 mt-1">Hassle-free pre-paid return shipping on all domestic orders.</p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4">
              <div className="w-12 h-12 rounded-2xl bg-purple-50 text-purple-600 flex items-center justify-center flex-shrink-0">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">2-Year Precision Warranty</h3>
                <p className="text-xs text-slate-500 mt-1">Full replacement protection covering manufacturing and mechanical defects.</p>
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
