import type { Metadata } from "next";
import "./globals.css";
import { Navbar } from "@/components/Navbar";
import { CartDrawer } from "@/components/CartDrawer";
import { env } from "@/lib/env";

export const metadata: Metadata = {
  title: {
    template: "%s | SHOP - Curated Modern Storefront",
    default: "SHOP | Precision-Crafted Goods & Modern Essentials",
  },
  description:
    "Discover engineered everyday essentials, precision home goods, and crafted accessories with fast fulfillment and secure Stripe checkout.",
  metadataBase: new URL(env.NEXT_PUBLIC_APP_URL),
  openGraph: {
    title: "SHOP | Precision-Crafted Goods & Modern Essentials",
    description:
      "Engineered everyday essentials, precision home goods, and crafted accessories.",
    siteName: "SHOP",
    type: "website",
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title: "SHOP | Precision-Crafted Goods",
    description: "Engineered everyday essentials with fast fulfillment.",
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen flex flex-col antialiased bg-slate-50 text-slate-900 selection:bg-indigo-500 selection:text-white">
        <Navbar />
        <div className="flex-1 flex flex-col">{children}</div>
        <CartDrawer />
      </body>
    </html>
  );
}
