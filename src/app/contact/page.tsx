import Link from "next/link";
import { storeBrand } from "@/lib/store-brand";

export default function ContactPage() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-16">
      <h1 className="text-4xl font-semibold tracking-tight">Contact {storeBrand.name}</h1>
      <p className="mt-4 text-slate-600">For help with products, orders, and delivery, see our store information.</p>
      {storeBrand.supportEmail && !storeBrand.demo
        ? <a className="mt-6 block underline" href={`mailto:${storeBrand.supportEmail}`}>{storeBrand.supportEmail}</a>
        : <p className="mt-6">Email support is unavailable for this storefront.</p>}
      <Link className="mt-6 inline-block underline" href="/faq">View frequently asked questions</Link>
    </main>
  );
}
