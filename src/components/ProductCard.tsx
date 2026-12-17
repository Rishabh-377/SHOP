"use client";

import { useState } from "react";
import Image from "next/image";
import { catalogGallery, catalogImage, catalogPlaceholder } from "@/lib/catalog-images";
import { StorefrontLink } from "@/components/storefront/StorefrontLink";
import { formatMoney } from "@/lib/money";
import { useSavedWishlist } from "@/components/SavedWishlist";
import { ArrowUpRight, Heart } from "lucide-react";

interface ProductCardProps {
  preview?: boolean;
  product: {
    id: string;
    title: string;
    slug?: string;
    priceInCents: number;
    currency?: string;
    compareAtCents?: number | null;
    imageUrl: string;
    galleryUrls?: string | null;
    inventoryCount?: number;
    category?: { name: string } | null;
  };
}

export function ProductCard({ product, preview = false }: ProductCardProps) {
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
  const [alternate, setAlternate] = useState<{ src: string; ready: boolean } | null>(null);

  function requestAlternate(event: React.PointerEvent<HTMLElement>) {
    if (alternate || photo === catalogPlaceholder || !event.currentTarget.closest("[data-pointer-ready]") ||
        (event.pointerType !== "mouse" && event.pointerType !== "pen")) return;
    const src = catalogGallery(photo, product.galleryUrls).find(url => url !== photo &&
      catalogImage(product.slug ?? "", url) !== catalogPlaceholder);
    if (src) setAlternate({ src, ready: false });
  }

  return (
    <div className="shop-product-card group relative flex h-full flex-col">
      {/* Product Image Link Container */}
      <StorefrontLink preview={preview}
        href={`/products/${product.slug || product.id}`}
        className="shop-card-link" data-pointer-surface="product" onPointerEnter={requestAlternate}
        aria-label={`View details for ${product.title}`}
      >
        <div className="shop-card-visual"><Image
          src={photo}
          alt=""
          onError={() => setImageFailed(true)}
          fill
          sizes="(max-width: 1024px) 50vw, (max-width: 1280px) 33vw, 25vw"
          className="object-cover object-center"
        />
        {alternate && photo !== catalogPlaceholder && <Image src={alternate.src} alt="" fill
          sizes="(max-width: 1024px) 50vw, (max-width: 1280px) 33vw, 25vw"
          className="shop-card-alternate object-cover object-center" data-ready={alternate.ready}
          onLoad={() => setAlternate({ ...alternate, ready: true })} />}
        </div>

        <span className="shop-card-hover-arrow" aria-hidden="true"><ArrowUpRight size={16} /></span>
      </StorefrontLink>
      {photo === catalogPlaceholder && <span className="pointer-events-none absolute inset-x-0 top-0 grid aspect-[1.05] place-content-center px-2 text-center text-xs text-[#535a4e]">Photo unavailable</span>}
      <div className="pointer-events-none absolute left-2.5 top-2.5 flex flex-col gap-1">
        {hasSavings && (
          <span className="rounded-full bg-emerald-800 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white shadow-sm">
            Save {Math.round(((product.compareAtCents! - product.priceInCents) / product.compareAtCents!) * 100)}%
          </span>
        )}
        {isOutOfStock && (
          <span className="rounded-full bg-slate-900/80 px-2.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm">
            Sold Out
          </span>
        )}
      </div>
      {/* Wishlist Heart Action Button */}
        <button
          type="button"
          onClick={preview ? undefined : handleWishlistToggle}
          disabled={preview || pending}
          aria-pressed={!preview && inWishlist}
          className="absolute top-2.5 right-2.5 shop-card-wishlist shadow-sm active:scale-95"
          aria-label={!preview && inWishlist ? "Remove from wishlist" : "Add to wishlist"}
        >
          <Heart
            className={`w-4 h-4 transition-colors ${
              !preview && inWishlist ? "fill-rose-500 text-rose-500" : ""
            }`}
          />
        </button>

      {/* Product Information */}
      <div className="mt-3 flex flex-1 flex-col justify-between px-2 pb-2">
        <div>
          {product.category && (
            <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--shop-ink)]">
              {product.category.name}
            </span>
          )}
          <h3 className="text-base font-semibold leading-tight text-[var(--shop-ink)] break-words">
            <StorefrontLink preview={preview} href={`/products/${product.slug || product.id}`}>
              {product.title}
            </StorefrontLink>
          </h3>
        </div>

        <div className="mt-2 flex items-baseline gap-2">
          <span className="text-base font-bold text-slate-900">
            {formatMoney(product.priceInCents, product.currency ?? "usd")}
          </span>
          {hasSavings && (
            <span className="text-xs text-[var(--shop-ink)] line-through">
              {formatMoney(product.compareAtCents!, product.currency ?? "usd")}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
