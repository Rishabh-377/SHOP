"use client";

import { usePathname } from "next/navigation";
import { StorefrontLink } from "./StorefrontLink";
import { MotionScene } from "@/components/motion/MotionScene";
import { MotionPreference } from "@/components/motion/MotionControls";
import type { StorefrontProfile } from "@/lib/storefront-profile";

export function Footer({ profile, preview = false, reduced = false, publicDemo = false }: { profile: StorefrontProfile; preview?: boolean; reduced?: boolean; publicDemo?: boolean }) {
  const path = usePathname();
  if (!preview && path.startsWith("/admin")) return null;
  return <footer className="shop-footer">
    <MotionScene reduced={reduced || !(preview || path === "/" || path.startsWith("/products/")) || !profile.motion.accents} pointer={profile.motion.pointer && profile.motion.accents}>
      <div className="shop-footer-top">
        <section><h2>{profile.name}</h2>{profile.footer && <p>{profile.footer}</p>}<StorefrontLink preview={preview} href="/contact">Contact</StorefrontLink></section>
        <section><h2>Explore</h2><div className="grid">
          <StorefrontLink preview={preview} href="/#catalog">Catalog</StorefrontLink><StorefrontLink preview={preview} href="/faq">Store information</StorefrontLink>{publicDemo ? <>
            <StorefrontLink href="/demo/orders">Demo orders</StorefrontLink>
            <StorefrontLink href="/demo/merchant">Merchant showcase</StorefrontLink>
            <StorefrontLink href="/demo/brand">Try branding</StorefrontLink>
          </> : <StorefrontLink preview={preview} href="/account/orders">Order history</StorefrontLink>}
          {profile.social.map(link => <StorefrontLink preview={preview} href={link.href} key={link.href}>{link.label}</StorefrontLink>)}
        </div></section>
        <section><h2>Policies</h2><div className="grid">
          <StorefrontLink preview={preview} href="/policies/shipping">Shipping</StorefrontLink><StorefrontLink preview={preview} href="/policies/returns">Returns and refunds</StorefrontLink>
          <StorefrontLink preview={preview} href="/policies/privacy">Privacy</StorefrontLink><StorefrontLink preview={preview} href="/policies/terms">Terms</StorefrontLink>
        </div></section>
        {profile.motion.accents && <div aria-hidden="true" className="shop-dial" data-pointer-surface="dial"><span data-scroll-accent><span>✳</span></span></div>}
      </div>
      <p aria-hidden="true" className="shop-footer-wordmark" data-type-reveal={profile.motion.accents ? "" : undefined} data-long={profile.name.length > 7}>{profile.name}</p>
      <div className="shop-footer-note"><span>© {profile.name}</span>{preview ? <span className="shop-motion-control inline-flex items-center">Motion: {reduced ? "reduced" : "preview"}</span> : <MotionPreference />}</div>
    </MotionScene>
  </footer>;
}
