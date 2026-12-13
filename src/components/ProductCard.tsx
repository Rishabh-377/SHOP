"use client";

import { useState } from "react";
import Image from "next/image";
import { catalogImage, catalogPlaceholder } from "@/lib/catalog-images";
import Link from "next/link";
import { formatMoney } from "@/lib/money";
import { useSavedWishlist } from "@/components/SavedWishlist";
import { Heart } from "lucide-react";

interface ProductCardProps {
  product: {
    id: string;
    title: string;
    slug?: string;
    priceInCents: number;
    currency?: string;
    compareAtCents?: number | null;
    imageUrl: string;
    inventoryCount?: number;
    category?: { name: string } | null;
  };
}

export function ProductCard({ product }: ProductCardProps) {
  const { items, addItem, removeItem, pending } = useSavedWishlist();
  const inWishlist = items.some((item) => item.id === product.id);

  const isOutOfStock = product.inventoryCount !== undefined && product.inventoryCount <= 0;
  const hasSavings = product.compareAtCents && product.compareAtCents > product.priceInCents;

  const handleWishlistToggle = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (inWishlist) {
      removeItem(product.id);

    } else {
      addItem({
        id: product.id,
        title: product.title,
        priceInCents: product.priceInCents, currency: product.currency,
        imageUrl: catalogImage(product.slug ?? "", product.imageUrl),
        inventoryCount: product.inventoryCount ?? 0,
        description: "",
      });

    }
  };

  const [imageFailed, setImageFailed] = useState(false);
  const photo = imageFailed ? catalogPlaceholder : catalogImage(product.slug ?? "", product.imageUrl);

  return (
    <div className="group relative flex flex-col rounded-2xl bg-white border border-[#dbdfd2] p-2 sm:p-3 transition-all duration-300 hover:shadow-lg hover:border-slate-300">
      {/* Product Image Link Container */}
      <Link
        href={`/products/${product.slug || product.id}`}
        className="relative aspect-[5/4] w-full overflow-hidden rounded-xl bg-slate-100 block"
        aria-label={`View details for ${product.title}`}
      >
        <Image
          src={photo}
          alt={photo === catalogPlaceholder ? "" : product.title}
          onError={() => setImageFailed(true)}
          fill
          sizes="(max-width: 1024px) 50vw, (max-width: 1280px) 33vw, 25vw"
          className="object-cover object-center transition-transform duration-500 group-hover:scale-105"
        />

        {photo === catalogPlaceholder && <span className="absolute inset-0 grid place-content-center px-2 text-center text-xs text-[#535a4e]">Photo unavailable</span>}
        {/* Status and Discount Badges */}
        <div className="absolute top-2.5 left-2.5 flex flex-col gap-1">
          {hasSavings && (
            <span className="rounded-full bg-emerald-800 px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase text-white shadow-sm">
              Save {Math.round(((product.compareAtCents! - product.priceInCents) / product.compareAtCents!) * 100)}%
            </span>
          )}
          {isOutOfStock && (
            <span className="rounded-full bg-slate-900/80 backdrop-blur-sm px-2.5 py-0.5 text-[10px] font-semibold text-white">
              Sold Out
            </span>
          )}
        </div>

      </Link>
      {/* Wishlist Heart Action Button */}
        <button
          type="button"
          onClick={handleWishlistToggle}
          disabled={pending}
          aria-pressed={inWishlist}
          className="absolute top-2.5 right-2.5 rounded-full bg-white/90 backdrop-blur-sm p-2 text-slate-400 hover:text-rose-500 shadow-sm transition-all active:scale-90"
          aria-label={inWishlist ? "Remove from wishlist" : "Add to wishlist"}
        >
          <Heart
            className={`w-4 h-4 transition-colors ${
              inWishlist ? "fill-rose-500 text-rose-500" : ""
            }`}
          />
        </button>

      {/* Product Information */}
      <div className="mt-3 flex flex-1 flex-col justify-between">
        <div>
          {product.category && (
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
              {product.category.name}
            </span>
          )}
          <h3 className="text-sm font-semibold text-slate-900 line-clamp-2 group-hover:text-emerald-800 transition-colors">
            <Link href={`/products/${product.slug || product.id}`}>
              {product.title}
            </Link>
          </h3>
        </div>

        <div className="mt-2 flex items-baseline gap-2">
          <span className="text-base font-bold text-slate-900">
            {formatMoney(product.priceInCents, product.currency ?? "usd")}
          </span>
          {hasSavings && (
            <span className="text-xs text-slate-400 line-through">
              {formatMoney(product.compareAtCents!, product.currency ?? "usd")}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
