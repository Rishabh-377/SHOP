"use client";

import { catalogImage } from "@/lib/catalog-images";
import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSavedWishlist } from "@/components/SavedWishlist";
import { useCartStore } from "@/store/cartStore";
import { formatMoney } from "@/lib/money";
import { Heart, ShoppingBag, Trash2, ArrowLeft } from "lucide-react";

export default function WishlistPage() {
  const [isMounted, setIsMounted] = useState(false);
  const { items, removeItem, clearWishlist, error, pending } = useSavedWishlist();
  const { addItem } = useCartStore();

  useEffect(() => {
    setIsMounted(true);
  }, []);

  if (!isMounted) return null;

  return (
    <div className="min-h-screen bg-slate-50 py-10 sm:py-16">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="flex items-center justify-between pb-6 border-b border-slate-200">
          <div>
            <Link
              href="/"
              className="inline-flex items-center text-xs font-semibold text-slate-500 hover:text-slate-900 transition-colors mb-2"
            >
              <ArrowLeft className="w-3.5 h-3.5 mr-1" />
              <span>Continue Browsing</span>
            </Link>
            <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">
              Saved Wishlist ({items.length})
            </h1>
          </div>

          {items.length > 0 && (
            <button
              type="button"
              onClick={clearWishlist}
              disabled={pending}
              className="text-xs font-semibold text-slate-400 hover:text-red-600 transition-colors"
            >
              Clear all
            </button>
          )}
        </div>

        {error && <p role="alert">Could not load or update your account wishlist. Try again.</p>}
        {pending && <p role="status">Updating wishlist…</p>}
        {items.length === 0 ? (
          <div className="rounded-3xl border border-slate-200/80 bg-white p-12 text-center space-y-4">
            <Heart className="w-12 h-12 mx-auto text-slate-300" />
            <h3 className="text-base font-bold text-slate-900">Your wishlist is empty</h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              Save items you love by tapping the heart icon on any product page.
            </p>
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-6 py-3 text-xs font-semibold text-white shadow-md hover:bg-slate-800 transition-colors"
            >
              Explore Catalog
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {items.map((product) => (
              <div
                key={product.id}
                className="shop-wishlist-card rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm hover:shadow-md transition-all flex flex-col justify-between space-y-4"
              >
                <div className="space-y-3">
                  <div className="shop-wishlist-image relative aspect-square w-full rounded-2xl bg-slate-100 overflow-hidden border border-slate-200/60">
                    <Image
                      src={catalogImage("", product.imageUrl)}
                      alt={product.title}
                      fill
                      sizes="(max-width: 640px) 100vw, 33vw"
                      className="object-cover object-center"
                    />
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => removeItem(product.id)}
                      className="absolute top-3 right-3 rounded-full bg-white/90 backdrop-blur-sm p-2 text-slate-400 hover:text-red-600 shadow-sm transition-colors"
                      aria-label="Remove from wishlist"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div>
                    <h3 className="font-bold text-slate-900 line-clamp-1">{product.title}</h3>
                    <p className="text-sm font-extrabold text-indigo-600 mt-1">
                      {formatMoney(product.priceInCents, product.currency ?? "usd")}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={pending || product.inventoryCount <= 0}
                  onClick={() => {
                    addItem(product, 1);
                    removeItem(product.id);
                  }}
                  className="w-full flex items-center justify-center gap-2 rounded-xl bg-slate-900 py-3 px-4 text-xs font-semibold text-white shadow-sm hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 transition-all"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>{product.inventoryCount <= 0 ? "Out of Stock" : "Move to Cart"}</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
