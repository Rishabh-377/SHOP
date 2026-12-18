import { demoCommerce, demoProduct, demoProducts } from "@/lib/public-demo/catalog";
import { bundledPublicDemo, publicDemoRequested } from "../../../../scripts/public-demo-config.cjs";
import { readIndianCommerce } from "@/lib/indian-commerce";
import { publishedStorefront } from "@/lib/storefront-brand";
import { getCatalogCurrency } from "@/lib/merchant-settings";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { env } from "@/lib/env";
import { formatMoney } from "@/lib/money";
import { generateProductJsonLd } from "@/lib/seo";
import { AddToCartButton } from "@/components/AddToCartButton";
import { ProductCard } from "@/components/ProductCard";
import { MotionScene } from "@/components/motion/MotionScene";
import { ProductImageGallery } from "@/components/ProductImageGallery";
import { ProductReviewsSection } from "@/components/ProductReviewsSection";
import { ArrowLeft } from "lucide-react";
import { catalogImage, catalogPlaceholder } from "@/lib/catalog-images";

interface ProductDetailPageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({
  params,
}: ProductDetailPageProps): Promise<Metadata> {
  const { id } = await params;
  const product = bundledPublicDemo() ? demoProduct(id) : await prisma.product.findFirst({
    omit: { reservedCount: true },
    where: {
      OR: [{ id }, { slug: id }],
      isActive: true, currency: await getCatalogCurrency(),
    },
  });

  if (!product) {
    return { title: "Product Not Found" };
  }

  const { name } = await publishedStorefront();
  const baseUrl = env.NEXT_PUBLIC_APP_URL;
  const productUrl = `${baseUrl}/products/${product.slug}`;

  return {
    title: product.title,
    description: product.description,
    alternates: {
      canonical: productUrl,
    },
    openGraph: {
      title: `${product.title} | ${name}`,
      description: product.description,
      url: productUrl,
      type: "website",
      siteName: name,
      images: [{ url: catalogImage(product.slug, product.imageUrl), width: 800, height: 800, alt: product.title }],
    },
    twitter: {
      card: "summary_large_image",
      title: `${product.title} | ${name}`,
      description: product.description,
      images: [catalogImage(product.slug, product.imageUrl)],
    },
  };
}

export default async function ProductDetailPage({
  params,
}: ProductDetailPageProps) {
  const { id } = await params;
  if (!id) notFound();

  const product = bundledPublicDemo() ? demoProduct(id) : await prisma.product.findFirst({
    omit: { reservedCount: true },
    where: {
      OR: [{ id }, { slug: id }],
      isActive: true, currency: await getCatalogCurrency(),
    },
    include: {
      category: true,
    },
  });

  if (!product) notFound();

  // Public demonstrations have no operational customer reviews.
  const reviews = publicDemoRequested() ? [] : await prisma.review.findMany({
    where: { productId: product.id, isApproved: true }, orderBy: { createdAt: "desc" },
  });
  const { motion } = await publishedStorefront();
  const relatedProducts = bundledPublicDemo() ? demoProducts({ sort: "newest" }).filter(item => item.id !== product.id).slice(0, 3) : await prisma.product.findMany({
    omit: { reservedCount: true },
    where: {
      id: { not: product.id },
      isActive: true, currency: product.currency,
    },
    take: 3,
    orderBy: { createdAt: "desc" },
  });

  const india = product.currency === "inr" ? (bundledPublicDemo() ? demoCommerce : await readIndianCommerce(prisma)) : null;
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
    <div className="shop-product-layout min-h-screen">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(generateProductJsonLd({ ...product, imageUrl: catalogImage(product.slug, product.imageUrl) })).replace(/</g, "\\u003c"),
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
            mainImage={catalogImage(product.slug, product.imageUrl)}
            galleryUrls={catalogImage(product.slug, product.imageUrl) === catalogPlaceholder ? null : product.galleryUrls}
            title={product.title}
            pointer={motion.pointer}
          />

          {/* Right Column: Information & Checkout Box */}
          <div className="shop-product-description flex flex-col space-y-6">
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

              <h1 className="shop-display mt-2 text-[clamp(2.35rem,5vw,5.4rem)] leading-[.93] text-[var(--shop-ink)]">
                {product.title}
              </h1>

              {reviews.length > 0 && (
                <p className="mt-2 text-sm text-slate-600">
                  {(reviews.reduce((total, review) => total + review.rating, 0) / reviews.length).toFixed(1)} / 5
                  from {reviews.length} customer reviews
                </p>
              )}

              {/* Price & MSRP comparison */}
              <div className="mt-4 flex items-baseline gap-3">
                <span className="text-3xl sm:text-4xl font-extrabold text-slate-900">
                  {formatMoney(product.priceInCents, product.currency ?? "usd")}
                </span>
                {hasSavings && (
                  <span className="text-lg text-[var(--shop-ink)] line-through">
                    {formatMoney(product.compareAtCents!, product.currency ?? "usd")}
                  </span>
                )}
                {hasSavings && (
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                    Save {Math.round(((product.compareAtCents! - product.priceInCents) / product.compareAtCents!) * 100)}%
                  </span>
                )}
              </div>
            </div>

            {india && <p className="text-sm text-slate-600">{india.merchant.registration === "UNREGISTERED" ?
              "No GST collected" : india.merchant.priceMode === "INCLUSIVE" ?
                "Listed price includes applicable GST" : "Applicable GST is added at checkout"}</p>}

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
                  priceInCents: product.priceInCents, currency: product.currency,
                  inventoryCount: product.inventoryCount,
                  imageUrl: catalogImage(product.slug, product.imageUrl),
                }}
              />
            </div>

            <Link href="/faq" className="text-sm underline underline-offset-4">Delivery and order information</Link>
          </div>
        </div>

        {/* Customer Reviews Section */}
        <ProductReviewsSection reviews={reviews} productId={product.id} />

        {/* Related Products */}
        {relatedProducts.length > 0 && (
          <section className="space-y-6 pt-8 border-t border-slate-200">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                Frequently Paired Together
              </h2>
              <p className="text-xs text-[var(--shop-ink)] mt-1">
                Complementary essentials precision-engineered for seamless utility.
              </p>
            </div>
            <MotionScene pointer={motion.pointer} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">
              {relatedProducts.map((rel) => (
                <ProductCard key={rel.id} product={rel} />
              ))}
            </MotionScene>
          </section>
        )}
      </main>
    </div>
  );
}
