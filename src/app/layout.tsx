import type { Metadata } from "next";
import "./globals.css";
import { Navbar } from "@/components/Navbar";
import { CartDrawer } from "@/components/CartDrawer";
import { env } from "@/lib/env";
import { getPublicStore } from "@/lib/merchant-settings";
import { getCurrentCustomer } from "@/lib/auth";
import { SavedWishlistProvider } from "@/components/SavedWishlist";

export async function generateMetadata(): Promise<Metadata> {
  const storeBrand = await getPublicStore();
  return {
    title: { template: `%s | ${storeBrand.name}`, default: `${storeBrand.name} | ${storeBrand.headline}` },
    description: storeBrand.description,
    metadataBase: new URL(env.NEXT_PUBLIC_APP_URL),
    openGraph: { title: storeBrand.name, description: storeBrand.description, siteName: storeBrand.name },
    robots: { index: !storeBrand.demo, follow: !storeBrand.demo },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [customer, branding] = await Promise.all([getCurrentCustomer(), getPublicStore()]);
  return (
    <html lang="en">
      <body className="min-h-screen flex flex-col antialiased bg-slate-50 text-slate-900 selection:bg-indigo-500 selection:text-white">
        <SavedWishlistProvider customerId={customer?.userId}>
        <Navbar name={branding.name} announcement={branding.announcement} demo={branding.demo} />
        <div className="flex-1 flex flex-col">{children}</div>
        <CartDrawer />
        </SavedWishlistProvider>
      </body>
    </html>
  );
}
