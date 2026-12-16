"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import { MotionScene } from "@/components/motion/MotionScene";
import { MotionPreference } from "@/components/motion/MotionControls";
import type { StorefrontProfile } from "@/lib/storefront-profile";

export function Footer({ profile }: { profile: StorefrontProfile }) {
  const path = usePathname();
  if (path.startsWith("/admin")) return null;
  return <footer className="shop-footer">
    <MotionScene reduced={path.startsWith("/checkout") || path.startsWith("/orders") || !profile.motion.accents}>
      <div className="shop-footer-top">
        <section><h2>{profile.name}</h2>{profile.footer && <p>{profile.footer}</p>}<Link href="/contact">Contact</Link></section>
        <section><h2>Explore</h2><div className="grid">
          <Link href="/#catalog">Catalog</Link><Link href="/faq">Store information</Link><Link href="/account/orders">Order history</Link>
          {profile.social.map(link => <a href={link.href} key={link.href} rel="noopener noreferrer">{link.label}</a>)}
        </div></section>
        <section><h2>Policies</h2><div className="grid">
          <Link href="/policies/shipping">Shipping</Link><Link href="/policies/returns">Returns and refunds</Link>
          <Link href="/policies/privacy">Privacy</Link><Link href="/policies/terms">Terms</Link>
        </div></section>
        {profile.motion.accents && <div aria-hidden="true" className="shop-dial"><span>✳</span></div>}
      </div>
      <p aria-hidden="true" className="shop-footer-wordmark" data-reveal data-long={profile.name.length > 7}>{profile.name}</p>
      <div className="shop-footer-note"><span>© {profile.name}</span><MotionPreference /></div>
    </MotionScene>
  </footer>;
}
