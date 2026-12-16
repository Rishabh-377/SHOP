"use client";

import { useState } from "react";
import Image from "next/image";
import { catalogPlaceholder, isTrustedCatalogImage } from "@/lib/catalog-images";

export function ProductImageGallery({
  mainImage,
  galleryUrls,
  title,
}: {
  mainImage: string;
  galleryUrls?: string | null;
  title: string;
}) {
  let images: string[] = [mainImage];
  try {
    if (galleryUrls) {
      const parsed = JSON.parse(galleryUrls);
      if (Array.isArray(parsed) && parsed.length > 0) {
        images = [...new Set([mainImage, ...parsed.filter((entry): entry is string =>
          typeof entry === "string" && isTrustedCatalogImage(entry))])];
      }
    }
  } catch {}

  const [activeImage, setActiveImage] = useState(images[0]);

  return (
    <div className="space-y-4">
      {/* Primary Display View */}
      <div className="relative aspect-square w-full rounded-3xl bg-white border border-slate-200/80 overflow-hidden shadow-sm">
        <Image
          src={activeImage}
          alt={activeImage === catalogPlaceholder ? "" : title}
          onError={() => setActiveImage(catalogPlaceholder)}
          fill
          priority
          sizes="(max-width: 768px) 100vw, 50vw"
          className="object-cover shop-page-enter object-center transition-all duration-300"
        />
        {activeImage === catalogPlaceholder && <p className="absolute inset-0 grid place-content-center text-slate-700">Photo unavailable</p>}
      </div>

      {/* Thumbnails */}
      {images.length > 1 && (
        <div className="flex flex-wrap items-center gap-3">
          {images.map((img, idx) => (
            <button
              key={img}
              type="button"
              onClick={() => setActiveImage(img)}
              aria-label={`View image ${idx + 1}`}
              aria-pressed={activeImage === img}
              className={`relative h-20 w-20 rounded-2xl overflow-hidden border-2 transition-all ${
                activeImage === img
                  ? "border-indigo-600 shadow-md scale-105"
                  : "border-slate-200 hover:border-slate-300 opacity-70 hover:opacity-100"
              }`}
            >
              <Image
                src={img}
                alt={`${title} thumbnail ${idx + 1}`}
                fill
                sizes="80px"
                className="object-cover object-center"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
