import Image from "next/image";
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
  const products = await prisma.product.findMany({ where: { currency, isActive: true, isFeatured: true,
    ...(profile.collection.category ? { category: { slug: profile.collection.category } } : {}) },
    take: 24, orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    select: { id: true, slug: true, title: true, priceInCents: true, currency: true, imageUrl: true } });
  return <main style={storefrontStyle(profile)} className="shop-public">
    <p className="shop-announcement">Private draft preview · {profile.name}{store.demo && " · Sample data · Payments disabled"}</p>
    {profile.announcement && <p className="shop-announcement">{profile.announcement}</p>}
    <header className="shop-nav-wrap">
      <div className="shop-nav">
        <div className="shop-nav-left"><span className="px-2 text-sm font-semibold">Catalog</span></div>
        <div className="shop-nav-brand">
          {profile.logo ? <Image className="shop-nav-logo" src={storefrontAssetUrl(profile.logo.id, true)}
            alt={profile.logo.alt} width={144} height={33} unoptimized /> : profile.name}
        </div>
        <div className="shop-nav-actions text-xs"><span className="px-2">Preview</span></div>
      </div>
    </header>
    <Editorial profile={profile} products={products} demo={store.demo} reduced={params.motion === "reduced"} preview />
    <section id="preview-catalog" className="shop-catalog"><h2 className="shop-catalog-title">Shop the collection</h2>
      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {products.map(item => <li key={item.id}>{item.title}</li>)}</ul>
    </section>
    <footer className="shop-footer"><p>{profile.footer}</p><p className="shop-footer-wordmark">{profile.name}</p></footer>
  </main>;
}
