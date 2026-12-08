"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useCartStore } from "@/store/cartStore";
import { useWishlistStore } from "@/store/wishlistStore";
import { SearchModal } from "@/components/SearchModal";
import { ShoppingBag, Heart, Search, User } from "lucide-react";

export function Navbar() {
  const [isMounted, setIsMounted] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const { openCart, getTotalItems } = useCartStore();
  const { items: wishlistItems } = useWishlistStore();

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const totalCartItems = isMounted ? getTotalItems() : 0;
  const totalWishlistItems = isMounted ? wishlistItems.length : 0;

  return (
    <>
      <header className="sticky top-0 z-40 w-full border-b border-slate-200/80 bg-white/80 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          {/* Brand Logo */}
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="w-8 h-8 rounded-lg bg-slate-900 flex items-center justify-center text-white font-bold text-sm tracking-wider group-hover:bg-indigo-600 transition-colors">
              S
            </div>
            <span className="text-lg font-extrabold tracking-tight text-slate-900 group-hover:text-indigo-600 transition-colors">
              SHOP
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

          {/* Right Action Icons: Search, Wishlist, Account, Cart */}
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
