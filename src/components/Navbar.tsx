"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { StorefrontLink } from "@/components/storefront/StorefrontLink";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useCartStore } from "@/store/cartStore";
import { useSavedWishlist } from "@/components/SavedWishlist";
import { SearchModal } from "@/components/SearchModal";
import { ShoppingBag, Heart, Search, User, Menu } from "lucide-react";

export function Navbar({ name, announcement, demo, logo, logoAlt, links, preview = false, publicDemo = false }: {
  name: string; announcement: string; demo: boolean; logo?: string; logoAlt?: string; preview?: boolean; publicDemo?: boolean; links: { href: string; label: string }[];
}) {
  const pathname = usePathname();
  const [mounted, setMounted] = useState(false);
  const [search, setSearch] = useState(false);
  const [compact, setCompact] = useState(false);
  const menu = useRef<HTMLDetailsElement>(null);
  const { openCart, getTotalItems } = useCartStore();
  const { items } = useSavedWishlist();
  const closeSearch = useCallback(() => setSearch(false), []);
  useEffect(() => {
    setMounted(true);
    let previous: boolean | undefined;
    const scroll = () => {
      const next = window.scrollY > 64;
      if (next !== previous) { previous = next; setCompact(next); }
    };
    scroll();
    window.addEventListener("scroll", scroll, { passive: true });
    return () => window.removeEventListener("scroll", scroll);
  }, []);
  useEffect(() => { if (menu.current) menu.current.open = false; }, [pathname]);
  if (!preview && pathname.startsWith("/admin")) return null;
  const cartCount = mounted && !preview ? getTotalItems() : 0;
  const saved = mounted && !preview ? items.length : 0;
  return <>
    <a className="shop-skip" href="#storefront-content">Skip to content</a>
    {demo && <p className="shop-announcement">Demo store · Sample data · Payments disabled</p>}
    {announcement && <p className="shop-announcement">{announcement}</p>}
    <header className="shop-nav-wrap">
      <div className="shop-nav" data-compact={compact}>
        <div className="shop-nav-left">
          <details ref={menu} onKeyDown={event => {
            if (event.key === "Escape" && menu.current?.open) {
              menu.current.open = false;
              menu.current.querySelector("summary")?.focus();
            }
          }}>
            <summary className="shop-menu-toggle list-none"><Menu size={15} aria-hidden="true" />Menu</summary>
            <nav className="shop-nav-menu" aria-label="Store navigation" onClick={() => { if (menu.current) menu.current.open = false; }}>
              <StorefrontLink preview={preview} href="/#catalog">Catalog</StorefrontLink><StorefrontLink preview={preview} href="/faq">Store information</StorefrontLink><StorefrontLink preview={preview} href="/contact">Support</StorefrontLink>
              <StorefrontLink preview={preview} href="/wishlist" className="sm:hidden">Wishlist</StorefrontLink>{!publicDemo && <StorefrontLink preview={preview} href="/account" className="sm:hidden">Account</StorefrontLink>}
              {links.map((link) => <StorefrontLink preview={preview} key={link.href} href={link.href}>{link.label}</StorefrontLink>)}
            </nav>
          </details>
          <StorefrontLink preview={preview} className="shop-nav-core px-3 text-sm font-semibold" href="/#catalog">Catalog</StorefrontLink>
          {publicDemo && <span className="shop-nav-demo-badge" aria-label="Public demo, payments disabled">Demo</span>}
        </div>
        <StorefrontLink preview={preview} className="shop-nav-brand" aria-label={name + " home"} href="/">
          {logo ? <Image src={logo} alt={logoAlt || name} unoptimized={preview} width={120} height={35} className="shop-nav-logo" /> : name}
        </StorefrontLink>
        <div className="shop-nav-actions">
          <button type="button" className="shop-nav-icon" aria-label="Search catalog" disabled={preview} onClick={preview ? undefined : () => setSearch(true)}><Search size={20} /></button>
          <StorefrontLink preview={preview} href="/wishlist" className="shop-nav-icon" aria-label={`Saved Wishlist with ${saved} items`}><Heart size={20} />{saved > 0 && <span className="shop-nav-badge">{saved}</span>}</StorefrontLink>
          {!publicDemo && <StorefrontLink preview={preview} href="/account" className="shop-nav-icon max-[365px]:hidden" aria-label="Customer Account"><User size={20} /></StorefrontLink>}
          <button type="button" className="shop-nav-icon" aria-label={`Shopping cart with ${cartCount} items`} disabled={preview} onClick={preview ? undefined : openCart}><ShoppingBag size={20} />
            {cartCount > 0 && <span className="shop-nav-badge">{cartCount > 99 ? "99+" : cartCount}</span>}</button>
        </div>
      </div>
    </header>
    {!preview && <SearchModal isOpen={search} onClose={closeSearch} />}
  </>;
}
