"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { formatPrice } from "@/lib/utils";
import { useWishlistStore } from "@/store/wishlistStore";
import { Heart } from "lucide-react";

interface ProductCardProps {
  product: {
    id: string;
    title: string;
    slug?: string;
    priceInCents: number;
    compareAtCents?: number | null;
    imageUrl: string;
    inventoryCount?: number;
    category?: { name: string } | null;
  };
}

export function ProductCard({ product }: ProductCardProps) {
  const { isInWishlist, addItem, removeItem } = useWishlistStore();
  const [inWishlist, setInWishlist] = useState(() => isInWishlist(product.id));

  const isOutOfStock = product.inventoryCount !== undefined && product.inventoryCount <= 0;
  const hasSavings = product.compareAtCents && product.compareAtCents > product.priceInCents;

  const handleWishlistToggle = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (inWishlist) {
      removeItem(product.id);
      setInWishlist(false);
    } else {
      addItem({
        id: product.id,
        title: product.title,
        priceInCents: product.priceInCents,
        imageUrl: product.imageUrl,
        inventoryCount: product.inventoryCount ?? 10,
        description: "",
      });
      setInWishlist(true);
    }
  };

  return (
    <div className="group relative flex flex-col rounded-2xl bg-white border border-slate-200/80 p-3.5 transition-all duration-300 hover:shadow-lg hover:border-slate-300">
      {/* Product Image Link Container */}
      <Link
        href={`/products/${product.slug || product.id}`}
        className="relative aspect-square w-full overflow-hidden rounded-xl bg-slate-100 block"
        aria-label={`View details for ${product.title}`}
      >
        <Image
          src={product.imageUrl}
          alt={product.title}
          fill
          sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
          className="object-cover object-center transition-transform duration-500 group-hover:scale-105"
        />

        {/* Status and Discount Badges */}
        <div className="absolute top-2.5 left-2.5 flex flex-col gap-1">
          {hasSavings && (
            <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase text-white shadow-sm">
              Save {Math.round(((product.compareAtCents! - product.priceInCents) / product.compareAtCents!) * 100)}%
            </span>
          )}
          {isOutOfStock && (
            <span className="rounded-full bg-slate-900/80 backdrop-blur-sm px-2.5 py-0.5 text-[10px] font-semibold text-white">
              Sold Out
            </span>
          )}
        </div>

        {/* Wishlist Heart Action Button */}
        <button
          type="button"
          onClick={handleWishlistToggle}
          className="absolute top-2.5 right-2.5 rounded-full bg-white/90 backdrop-blur-sm p-2 text-slate-400 hover:text-rose-500 shadow-sm transition-all active:scale-90"
          aria-label={inWishlist ? "Remove from wishlist" : "Add to wishlist"}
        >
          <Heart
            className={`w-4 h-4 transition-colors ${
              inWishlist ? "fill-rose-500 text-rose-500" : ""
            }`}
          />
        </button>
      </Link>

      {/* Product Information */}
      <div className="mt-3 flex flex-1 flex-col justify-between">
        <div>
          {product.category && (
            <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600">
              {product.category.name}
            </span>
          )}
          <h3 className="text-sm font-semibold text-slate-900 line-clamp-1 group-hover:text-indigo-600 transition-colors">
            <Link href={`/products/${product.slug || product.id}`}>
              {product.title}
            </Link>
          </h3>
        </div>

        <div className="mt-2 flex items-baseline gap-2">
          <span className="text-base font-bold text-slate-900">
            {formatPrice(product.priceInCents)}
          </span>
          {hasSavings && (
            <span className="text-xs text-slate-400 line-through">
              {formatPrice(product.compareAtCents!)}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
