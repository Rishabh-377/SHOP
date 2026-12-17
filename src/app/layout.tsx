import { headers } from "next/headers";
import { publicDemoRequested } from "../../scripts/public-demo-config.cjs";
import { currentDemoSession } from "@/lib/public-demo/session";
import { demoProfile } from "@/lib/public-demo/branding";
import type { Metadata } from "next";
import "@fontsource-variable/dm-sans";
import "./globals.css";
import "./storefront.css";
import { RouteFrame } from "@/components/storefront/RouteFrame";
import { Footer } from "@/components/storefront/Footer";
import { publishedStorefront, storefrontAssetUrl, storefrontStyle } from "@/lib/storefront-brand";
import { Navbar } from "@/components/Navbar";
import { CartDrawer } from "@/components/CartDrawer";
import { env } from "@/lib/env";
import { getPublicStore } from "@/lib/merchant-settings";
import { getCurrentCustomer } from "@/lib/auth";
import { SavedWishlistProvider } from "@/components/SavedWishlist";

export async function generateMetadata(): Promise<Metadata> {
  const [storeBrand, brand] = await Promise.all([getPublicStore(), publishedStorefront()]);
  const noIndex = publicDemoRequested() || storeBrand.demo || !!process.env.SHOP_ENV?.match(/demo|sandbox|staging|fixture/);
  return {
    title: { template: "%s | " + brand.name, default: brand.seo.title || brand.name + " | " + brand.tagline },
    description: brand.seo.description || brand.description,
    metadataBase: new URL(env.NEXT_PUBLIC_APP_URL),
    openGraph: { title: brand.seo.title || brand.name, description: brand.seo.description || brand.description, siteName: brand.name,
      images: brand.socialImage ? [{ url: storefrontAssetUrl(brand.socialImage.id), alt: brand.socialImage.alt }] : [] },
    icons: brand.favicon ? { icon: storefrontAssetUrl(brand.favicon) } : undefined,
    robots: { index: !noIndex, follow: !noIndex },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  if ((await headers()).get("x-shop-preview-document") === "1") {
    return <html lang="en"><body className="antialiased">{children}</body></html>;
  }
  const publicDemo = publicDemoRequested();
  const [customer, branding, published, session] = await Promise.all([
    publicDemo ? Promise.resolve(null) : getCurrentCustomer(), getPublicStore(), publishedStorefront(),
    publicDemo ? currentDemoSession() : Promise.resolve(null),
  ]);
  const profile = demoProfile(published, session?.brand);
  return (
    <html lang="en">
      <body style={storefrontStyle(profile)} data-accents={profile.motion.accents} className="shop-public min-h-screen flex flex-col antialiased">
        <SavedWishlistProvider customerId={customer?.userId}>
        <Navbar publicDemo={publicDemo} name={profile.name} announcement={profile.announcement} demo={branding.demo || publicDemo} links={profile.navigation}
          logoAlt={profile.logo?.alt} logo={profile.logo ? storefrontAssetUrl(profile.logo.id) : undefined} />
        <RouteFrame>{children}</RouteFrame>
        <Footer publicDemo={publicDemo} profile={profile} />
        <CartDrawer />
        </SavedWishlistProvider>
      </body>
    </html>
  );
}
