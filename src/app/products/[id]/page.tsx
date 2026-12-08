import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { env } from "@/lib/env";
import { formatPrice } from "@/lib/utils";
import { generateProductJsonLd } from "@/lib/seo";
import { AddToCartButton } from "@/components/AddToCartButton";
import { ProductCard } from "@/components/ProductCard";
import { ProductImageGallery } from "@/components/ProductImageGallery";
import { ProductReviewsSection } from "@/components/ProductReviewsSection";
import { ShieldCheck, Truck, RotateCcw, ArrowLeft, Star, Clock } from "lucide-react";

interface ProductDetailPageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({
  params,
}: ProductDetailPageProps): Promise<Metadata> {
  const { id } = await params;
  const product = await prisma.product.findFirst({
    omit: { reservedCount: true },
    where: {
      OR: [{ id }, { slug: id }],
      isActive: true,
    },
  });

  if (!product) {
    return { title: "Product Not Found" };
  }

  const baseUrl = env.NEXT_PUBLIC_APP_URL;
  const productUrl = `${baseUrl}/products/${product.slug}`;

  return {
    title: product.title,
    description: product.description,
    alternates: {
      canonical: productUrl,
    },
    openGraph: {
      title: `${product.title} | SHOP`,
      description: product.description,
      url: productUrl,
      type: "website",
      images: [{ url: product.imageUrl, width: 800, height: 800, alt: product.title }],
    },
    twitter: {
      card: "summary_large_image",
      title: `${product.title} | SHOP`,
      description: product.description,
      images: [product.imageUrl],
    },
  };
}

export default async function ProductDetailPage({
  params,
}: ProductDetailPageProps) {
  const { id } = await params;
  if (!id) notFound();

  const product = await prisma.product.findFirst({
    omit: { reservedCount: true },
    where: {
      OR: [{ id }, { slug: id }],
      isActive: true,
    },
    include: {
      category: true,
      reviews: {
        where: { isApproved: true },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!product) notFound();

  const relatedProducts = await prisma.product.findMany({
    omit: { reservedCount: true },
    where: {
      id: { not: product.id },
      isActive: true,
    },
    take: 3,
    orderBy: { createdAt: "desc" },
  });

  const isOutOfStock = product.inventoryCount <= 0;
  const isLowStock = product.inventoryCount > 0 && product.inventoryCount <= 5;
  const hasSavings = product.compareAtCents && product.compareAtCents > product.priceInCents;

  let specificationsMap: Record<string, string> = {};
  try {
    if (product.specifications) {
      specificationsMap = JSON.parse(product.specifications);
    }
  } catch {}

  return (
    <div className="min-h-screen bg-slate-50">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(generateProductJsonLd(product)),
        }}
      />

      {/* Breadcrumb Bar */}
      <nav className="border-b border-slate-200/80 bg-white" aria-label="Breadcrumb">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5">
          <ol className="flex items-center space-x-2 text-xs font-semibold text-slate-500">
            <li>
              <Link href="/" className="hover:text-slate-900 transition-colors">
                Catalog
              </Link>
            </li>
            {product.category && (
              <>
                <li>/</li>
                <li>
                  <Link
                    href={`/?category=${product.category.slug}`}
                    className="hover:text-slate-900 transition-colors"
                  >
                    {product.category.name}
                  </Link>
                </li>
              </>
            )}
            <li>/</li>
            <li className="font-bold text-slate-900 truncate max-w-xs sm:max-w-md">
              {product.title}
            </li>
          </ol>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-16 space-y-16">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 lg:gap-12 items-start">
          {/* Left Column: Image Gallery */}
          <ProductImageGallery
            mainImage={product.imageUrl}
            galleryUrls={product.galleryUrls}
            title={product.title}
          />

          {/* Right Column: Information & Checkout Box */}
          <div className="flex flex-col bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-8 shadow-sm space-y-6">
            <div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-xs font-bold uppercase tracking-wider text-indigo-600">
                  {product.category?.name || "Curated Essential"}
                </span>
                {isOutOfStock ? (
                  <span className="inline-flex items-center rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700 border border-red-200">
                    Sold Out
                  </span>
                ) : isLowStock ? (
                  <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700 border border-amber-200">
                    Only {product.inventoryCount} units remaining
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 border border-emerald-200">
                    In Stock ({product.inventoryCount} available)
                  </span>
                )}
              </div>

              <h1 className="mt-2 text-2xl sm:text-4xl font-extrabold tracking-tight text-slate-900">
                {product.title}
              </h1>

              {/* Star Rating Preview */}
              <div className="mt-2 flex items-center gap-2">
                <div className="flex text-amber-400">
                  {[...Array(5)].map((_, i) => (
                    <Star key={i} className="w-4 h-4 fill-amber-400 text-amber-400" />
                  ))}
                </div>
                <span className="text-xs text-slate-500 font-semibold">
                  5.0 ({product.reviews.length} reviews)
                </span>
              </div>

              {/* Price & MSRP comparison */}
              <div className="mt-4 flex items-baseline gap-3">
                <span className="text-3xl sm:text-4xl font-extrabold text-slate-900">
                  {formatPrice(product.priceInCents)}
                </span>
                {hasSavings && (
                  <span className="text-lg text-slate-400 line-through">
                    {formatPrice(product.compareAtCents!)}
                  </span>
                )}
                {hasSavings && (
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                    Save {Math.round(((product.compareAtCents! - product.priceInCents) / product.compareAtCents!) * 100)}%
                  </span>
                )}
              </div>
            </div>

            {/* Description */}
            <div className="border-t border-slate-100 pt-6">
              <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Description & Craftsmanship
              </h2>
              <p className="mt-3 text-sm text-slate-600 leading-relaxed whitespace-pre-line">
                {product.description}
              </p>
            </div>

            {/* Technical Specifications Table */}
            {Object.keys(specificationsMap).length > 0 && (
              <div className="border-t border-slate-100 pt-6">
                <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-3">
                  Technical Specifications
                </h2>
                <dl className="grid grid-cols-1 gap-y-2 text-xs">
                  {Object.entries(specificationsMap).map(([key, val]) => (
                    <div key={key} className="flex justify-between py-1 border-b border-slate-100">
                      <dt className="text-slate-500 font-medium">{key}</dt>
                      <dd className="text-slate-900 font-semibold">{val}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            {/* Add to Cart Component */}
            <div className="pt-4 border-t border-slate-100">
              <AddToCartButton
                product={{
                  id: product.id,
                  title: product.title,
                  description: product.description,
                  priceInCents: product.priceInCents,
                  inventoryCount: product.inventoryCount,
                  imageUrl: product.imageUrl,
                }}
              />
            </div>

            {/* Value Proposition Badges */}
            <div className="grid grid-cols-3 gap-2 pt-6 border-t border-slate-100 text-center">
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100">
                <Truck className="w-4 h-4 mx-auto text-indigo-600 mb-1" />
                <span className="text-[11px] font-bold text-slate-800 block">Free Express Delivery</span>
                <span className="text-[10px] text-slate-500">2-4 business days</span>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100">
                <RotateCcw className="w-4 h-4 mx-auto text-indigo-600 mb-1" />
                <span className="text-[11px] font-bold text-slate-800 block">30-Day Returns</span>
                <span className="text-[10px] text-slate-500">100% money back</span>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100">
                <ShieldCheck className="w-4 h-4 mx-auto text-indigo-600 mb-1" />
                <span className="text-[11px] font-bold text-slate-800 block">Encrypted Checkout</span>
                <span className="text-[10px] text-slate-500">Stripe PCI-DSS</span>
              </div>
            </div>
          </div>
        </div>

        {/* Customer Reviews Section */}
        <ProductReviewsSection reviews={product.reviews} productId={product.id} />

        {/* Related Products */}
        {relatedProducts.length > 0 && (
          <section className="space-y-6 pt-8 border-t border-slate-200">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                Frequently Paired Together
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Complementary essentials precision-engineered for seamless utility.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">
              {relatedProducts.map((rel) => (
                <ProductCard key={rel.id} product={rel} />
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
