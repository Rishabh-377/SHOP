import Link from "next/link";
import { getPublicStore } from "@/lib/merchant-settings";

export default async function ContactPage() {
  const storeBrand = await getPublicStore();
  return (
    <main className="mx-auto max-w-3xl px-5 py-16">
      <h1 className="text-4xl font-semibold tracking-tight">Contact {storeBrand.name}</h1>
      <p className="mt-4 text-slate-600">For help with products, orders, and delivery, see our store information.</p>
      {storeBrand.supportEmail && !storeBrand.demo
        ? <a className="mt-6 block underline" href={`mailto:${storeBrand.supportEmail}`}>{storeBrand.supportEmail}</a>
        : <p className="mt-6">Email support is unavailable for this storefront.</p>}
      {storeBrand.contact && <p className="mt-4 whitespace-pre-wrap">{storeBrand.contact}</p>}
      {storeBrand.businessAddress && <address className="mt-4 whitespace-pre-wrap not-italic">{storeBrand.businessAddress}</address>}
      <Link className="mt-6 inline-block underline" href="/faq">View frequently asked questions</Link>
    </main>
  );
}
