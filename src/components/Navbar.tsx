"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useCartStore } from "@/store/cartStore";
import { useSavedWishlist } from "@/components/SavedWishlist";
import { SearchModal } from "@/components/SearchModal";
import { ShoppingBag, Heart, Search, User, Menu } from "lucide-react";

export function Navbar({ name, announcement, demo, logo, links }: {
  name: string; announcement: string; demo: boolean; logo?: string; links: { href: string; label: string }[];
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
  if (pathname.startsWith("/admin")) return null;
  const cartCount = mounted ? getTotalItems() : 0;
  const saved = mounted ? items.length : 0;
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
              <Link href="/#catalog">Catalog</Link><Link href="/faq">Store information</Link><Link href="/contact">Support</Link>
              <Link href="/wishlist" className="sm:hidden">Wishlist</Link><Link href="/account" className="sm:hidden">Account</Link>
              {links.map((link) => <Link key={link.href} href={link.href}>{link.label}</Link>)}
            </nav>
          </details>
          <Link className="shop-nav-core px-3 text-sm font-semibold" href="/#catalog">Catalog</Link>
        </div>
        <Link className="shop-nav-brand" aria-label={name + " home"} href="/">
          {logo ? <Image src={logo} alt={name} width={120} height={35} className="shop-nav-logo" /> : name}
        </Link>
        <div className="shop-nav-actions">
          <button type="button" className="shop-nav-icon" aria-label="Search catalog" onClick={() => setSearch(true)}><Search size={20} /></button>
          <Link href="/wishlist" className="shop-nav-icon" aria-label={`Saved Wishlist with ${saved} items`}><Heart size={20} />{saved > 0 && <span className="shop-nav-badge">{saved}</span>}</Link>
          <Link href="/account" className="shop-nav-icon max-[365px]:hidden" aria-label="Customer Account"><User size={20} /></Link>
          <button type="button" className="shop-nav-icon" aria-label={`Shopping cart with ${cartCount} items`} onClick={openCart}><ShoppingBag size={20} />
            {cartCount > 0 && <span className="shop-nav-badge">{cartCount > 99 ? "99+" : cartCount}</span>}</button>
        </div>
      </div>
    </header>
    <SearchModal isOpen={search} onClose={closeSearch} />
  </>;
}
