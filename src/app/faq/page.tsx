import Link from "next/link";
import { publishedStorefront } from "@/lib/storefront-brand";

const questions = [
  ["Where can I ship an order?", "US storefronts use USD. Indian storefronts use INR and check delivery by state and PIN. The checkout shows the shipping estimate and applicable tax before order review."],
  ["How can I check an order?", "Sign in and open your order history. If you checked out as a guest, use the confirmation page in the same browser."],
  ["Can I cancel or return an order online?", "Eligible orders offer a return request on the order details page. For cancellations or other help, use the support page."],
] as const;

export default async function FAQPage() {
  const store = await publishedStorefront();
  return <main className="mx-auto max-w-3xl space-y-5 px-5 py-16">
    <h1 className="shop-display text-5xl">Store information</h1>
    {questions.map(([question, answer]) => <details className="rounded-xl border bg-white p-4" key={question}>
      <summary className="cursor-pointer font-semibold">{question}</summary><p className="mt-3 leading-relaxed text-slate-700">{answer}</p>
    </details>)}
    {store.policies.shipping && <section><h2 className="text-lg font-semibold">Shipping policy</h2>
      <p className="mt-2 whitespace-pre-wrap">{store.policies.shipping}</p></section>}
    {store.policies.returns && <section><h2 className="text-lg font-semibold">Return policy</h2>
      <p className="mt-2 whitespace-pre-wrap">{store.policies.returns}</p></section>}
    <Link href="/contact" className="inline-block underline">Support</Link>
  </main>;
}
