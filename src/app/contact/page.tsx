import Link from "next/link";
import { publishedStorefront } from "@/lib/storefront-brand";
import { getPublicStore } from "@/lib/merchant-settings";

export default async function ContactPage() {
  const [storeBrand, profile] = await Promise.all([getPublicStore(), publishedStorefront()]);
  return (
    <main className="mx-auto max-w-3xl px-5 py-16">
      <h1 className="shop-display text-[clamp(2.8rem,8vw,6rem)] leading-none">Contact {profile.name}</h1>
      <p className="mt-4 text-slate-600">For help with products, orders, and delivery, see our store information.</p>
      {profile.supportEmail && !storeBrand.demo
        ? <a className="mt-6 block underline" href={`mailto:${profile.supportEmail}`}>{profile.supportEmail}</a>
        : <p className="mt-6">Email support is unavailable for this storefront.</p>}
      {profile.contact && <p className="mt-4 whitespace-pre-wrap">{profile.contact}</p>}
      {profile.address && <address className="mt-4 whitespace-pre-wrap not-italic">{profile.address}</address>}
      <Link className="mt-6 inline-block underline" href="/faq">View frequently asked questions</Link>
    </main>
  );
}
