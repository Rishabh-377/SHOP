import Link from "next/link";
import { notFound } from "next/navigation";
import { publishedStorefront } from "@/lib/storefront-brand";

const policyPages = { shipping: "Shipping", returns: "Returns and refunds", privacy: "Privacy", terms: "Terms" } as const;

export default async function PolicyPage({ params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  if (!Object.hasOwn(policyPages, kind)) notFound();
  const key = kind as keyof typeof policyPages;
  const store = await publishedStorefront();
  return <main className="mx-auto w-full max-w-3xl space-y-6 px-5 py-12">
    <h1 className="shop-display text-[clamp(2.5rem,7vw,6rem)] leading-none">{policyPages[key]}</h1>
    {store.policies[key] ? <p className="whitespace-pre-wrap break-words text-lg leading-relaxed">{store.policies[key]}</p>
      : <p>Contact the store for its current {policyPages[key].toLowerCase()} information.</p>}
    {key === "returns" && <p>Open your order to check its return options.</p>}
    <Link className="shop-text-link" href="/contact">Contact the store</Link>
  </main>;
}
