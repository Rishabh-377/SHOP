"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCartStore } from "@/store/cartStore";
import { useSavedWishlist } from "@/components/SavedWishlist";
import { SearchModal } from "@/components/SearchModal";
import { ShoppingBag, Heart, Search, User } from "lucide-react";

export function Navbar({ name, announcement, demo }: { name: string; announcement: string; demo: boolean }) {
  const pathname = usePathname();
  const [isMounted, setIsMounted] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const { openCart, getTotalItems } = useCartStore();
  const { items: wishlistItems } = useSavedWishlist();

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const totalCartItems = isMounted ? getTotalItems() : 0;
  const totalWishlistItems = isMounted ? wishlistItems.length : 0;

  if (pathname.startsWith("/admin")) return null;

  return (
    <>
      {demo && <p className="bg-[#253f32] px-3 py-1.5 text-center text-xs font-medium text-white">Demo store · Sample data · Payments disabled</p>}
      {announcement && <p className="bg-[#e9eadf] px-3 py-2 text-center text-sm">{announcement}</p>}
      <header className="sticky top-0 z-40 w-full border-b border-slate-200/80 bg-white/80 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          {/* Brand Logo */}
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="w-8 h-8 rounded-lg bg-slate-900 flex items-center justify-center text-white font-bold text-sm tracking-wider group-hover:bg-indigo-600 transition-colors">
              {name.slice(0, 1)}
            </div>
            <span className="text-lg font-extrabold tracking-tight text-slate-900 group-hover:text-indigo-600 transition-colors">
              {name}
            </span>
          </Link>

          {/* Navigation Links */}
          <nav className="hidden md:flex items-center space-x-8 text-sm font-medium text-slate-600">
            <Link href="/" className="hover:text-slate-900 transition-colors">
              Catalog
            </Link>
            <Link href="/faq" className="hover:text-slate-900 transition-colors">
              FAQ
            </Link>
            <Link href="/contact" className="hover:text-slate-900 transition-colors">
              Support
            </Link>
          </nav>

          <details className="relative md:hidden">
            <summary className="cursor-pointer rounded-md px-2 py-2 text-sm">Menu</summary>
            <nav aria-label="Mobile navigation" className="absolute left-0 top-full z-50 grid w-40 gap-3 rounded-lg border bg-white p-4 shadow-lg">
              <Link href="/#catalog">Catalog</Link><Link href="/faq">FAQ</Link><Link href="/contact">Support</Link>
            </nav>
          </details>
          <div className="flex items-center space-x-1 sm:space-x-2">
            {/* Search Trigger */}
            <button
              type="button"
              onClick={() => setIsSearchOpen(true)}
              className="p-2.5 rounded-xl text-slate-700 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              aria-label="Search catalog"
            >
              <Search className="w-5 h-5" />
            </button>

            {/* Wishlist Link */}
            <Link
              href="/wishlist"
              className="relative p-2.5 rounded-xl text-slate-700 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              aria-label={`Saved Wishlist with ${totalWishlistItems} items`}
            >
              <Heart className="w-5 h-5" />
              {isMounted && totalWishlistItems > 0 && (
                <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white shadow-sm">
                  {totalWishlistItems}
                </span>
              )}
            </Link>

            {/* Customer Account Link */}
            <Link
              href="/account"
              className="p-2.5 rounded-xl text-slate-700 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              aria-label="Customer Account"
            >
              <User className="w-5 h-5" />
            </Link>

            {/* Cart Trigger */}
            <button
              type="button"
              onClick={openCart}
              className="relative flex items-center justify-center rounded-xl p-2.5 text-slate-700 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              aria-label={`Shopping cart with ${totalCartItems} items`}
            >
              <ShoppingBag className="w-5 h-5" />
              {isMounted && totalCartItems > 0 && (
                <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-indigo-600 px-1 text-[10px] font-bold text-white shadow-sm">
                  {totalCartItems > 99 ? "99+" : totalCartItems}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Global Search Overlay Modal */}
      <SearchModal isOpen={isSearchOpen} onClose={() => setIsSearchOpen(false)} />
    </>
  );
}
