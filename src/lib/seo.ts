import { env } from "@/lib/env";

export interface ProductMetadata {
  title: string;
  description: string;
  priceInCents: number;
  currency?: string;
  imageUrl: string;
  slug: string;
  inventoryCount: number;
}

export function generateProductJsonLd(product: ProductMetadata) {
  const baseUrl = env.NEXT_PUBLIC_APP_URL;
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.title,
    description: product.description,
    image: product.imageUrl,
    url: `${baseUrl}/products/${product.slug}`,
    offers: {
      "@type": "Offer",
      price: (product.priceInCents / 100).toFixed(2),
      priceCurrency: product.currency?.toUpperCase() ?? "USD",
      url: `${baseUrl}/products/${product.slug}`,
      availability:
        product.inventoryCount > 0
          ? "https://schema.org/InStock"
          : "https://schema.org/OutOfStock",
      itemCondition: "https://schema.org/NewCondition",
    },
  };
}
