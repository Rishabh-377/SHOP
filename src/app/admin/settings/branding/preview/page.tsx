import { Navbar } from "@/components/Navbar";
import { Catalog } from "@/components/storefront/Catalog";
import { Footer } from "@/components/storefront/Footer";
import { requireAdminPage } from "@/lib/auth";
import { defaultStorefront, storefrontAssetUrl, storefrontStyle } from "@/lib/storefront-brand";
import { getStorefrontWorkspace } from "@/lib/storefront-publication";
import { readStorefrontProfile } from "@/lib/storefront-profile";
import { getCatalogCurrency, getPublicStore } from "@/lib/merchant-settings";
import { prisma } from "@/lib/prisma";
import { Editorial } from "@/components/storefront/Editorial";

export default async function BrandingPreview({ searchParams }: { searchParams: Promise<{ motion?: string }> }) {
  await requireAdminPage("/admin/settings/branding/preview", "settings.write");
  const [workspace, defaults, currency, store, params] = await Promise.all([
    getStorefrontWorkspace(), defaultStorefront(), getCatalogCurrency(), getPublicStore(), searchParams,
  ]);
  const profile = readStorefrontProfile(workspace?.draft) ?? defaults;
  const [categories, products] = await Promise.all([
    prisma.category.findMany({ orderBy: { name: "asc" }, select: { name: true, slug: true } }),
    prisma.product.findMany({ omit: { reservedCount: true }, where: { currency, isActive: true },
      orderBy: [{ isFeatured: "desc" }, { createdAt: "desc" }, { id: "asc" }], include: { category: true } }),
  ]);
  const featured = products.filter(product => product.isFeatured &&
    (!profile.collection.category || product.category?.slug === profile.collection.category));
  const reduced = params.motion === "reduced";
  return <div style={storefrontStyle(profile)} className="shop-public" data-motion={reduced ? "reduced" : undefined}
    data-accents={profile.motion.accents}>
    <p className="shop-announcement">Private draft preview · {profile.name}</p>
    <Navbar name={profile.name} announcement={profile.announcement} demo={store.demo} links={profile.navigation}
      logo={profile.logo ? storefrontAssetUrl(profile.logo.id, true) : undefined} logoAlt={profile.logo?.alt} preview />
    <main id="storefront-content" tabIndex={-1}>
      <Editorial profile={profile} products={featured} demo={store.demo} reduced={reduced} preview />
      <Catalog categories={categories} products={products} reduced={reduced} accents={profile.motion.accents} pointer={profile.motion.pointer} preview />
    </main>
    <Footer profile={profile} reduced={reduced} preview />
  </div>;
}
