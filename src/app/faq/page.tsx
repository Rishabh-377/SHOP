import Link from "next/link";

const questions = [
  ["Where can I ship an order?", "The checkout supports US shipping addresses and prices are shown in USD. The order summary shows any charges before payment."],
  ["How can I check an order?", "Sign in and open your order history. If you checked out as a guest, use the confirmation page in the same browser."],
  ["Can I cancel or return an order online?", "Self-service cancellations, returns, and refunds are not available. See the support page for contact options."],
] as const;

export default function FAQPage() {
  return <main className="mx-auto max-w-3xl space-y-5 px-5 py-16">
    <h1 className="shop-display text-5xl">Store information</h1>
    {questions.map(([question, answer]) => <details className="rounded-xl border bg-white p-4" key={question}>
      <summary className="cursor-pointer font-semibold">{question}</summary><p className="mt-3 leading-relaxed text-slate-700">{answer}</p>
    </details>)}
    <Link href="/contact" className="inline-block underline">Support</Link>
  </main>;
}
