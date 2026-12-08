import Link from "next/link";
import { HelpCircle, Mail, ShieldCheck, Truck, RotateCcw } from "lucide-react";

export default function FAQPage() {
  const faqs = [
    {
      q: "What are your delivery timeframes and shipping costs?",
      a: "We offer complimentary worldwide carbon-neutral express shipping on all orders over $100. Standard delivery within the contiguous United States takes 2 to 4 business days. International orders typically arrive within 4 to 7 business days with full customs clearance.",
    },
    {
      q: "What is your return and exchange policy?",
      a: "We guarantee a 30-day trial period from the date of delivery. If you are not completely satisfied with your purchase, you may initiate a return for a 100% refund. We provide complimentary pre-paid return shipping labels.",
    },
    {
      q: "Are the products covered by warranty?",
      a: "Yes. Every precision item comes with our comprehensive 2-Year Limited Manufacturer Warranty covering structural, mechanical, and material integrity.",
    },
    {
      q: "How do I track my order status?",
      a: "Upon order confirmation, you will receive real-time tracking links. You can also monitor your live shipment progress through our customer portal at /account or directly via your order tracking URL.",
    },
    {
      q: "Which payment methods are accepted?",
      a: "We accept Visa, MasterCard, American Express, Apple Pay, Google Pay, and major international credit and debit cards processed through encrypted Stripe 256-bit checkout.",
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50 py-12 sm:py-20">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <div className="text-center space-y-3">
          <span className="text-xs font-bold uppercase tracking-wider text-indigo-600">
            Customer Support & Knowledge Base
          </span>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-900">
            Frequently Asked Questions
          </h1>
          <p className="text-base text-slate-600 max-w-xl mx-auto">
            Everything you need to know about our precision instruments, delivery logistics, and returns.
          </p>
        </div>

        <div className="rounded-3xl border border-slate-200/80 bg-white p-6 sm:p-10 shadow-sm divide-y divide-slate-100">
          {faqs.map((faq) => (
            <div key={faq.q} className="py-6 first:pt-0 last:pb-0 space-y-2">
              <h3 className="text-base font-bold text-slate-900">{faq.q}</h3>
              <p className="text-sm text-slate-600 leading-relaxed">{faq.a}</p>
            </div>
          ))}
        </div>

        <div className="rounded-3xl bg-indigo-600 p-8 sm:p-10 text-white text-center sm:text-left flex flex-col sm:flex-row items-center justify-between gap-6 shadow-xl">
          <div className="space-y-1">
            <h3 className="text-xl font-bold">Have an order-specific inquiry?</h3>
            <p className="text-sm text-indigo-100">Our concierge support team is available 7 days a week.</p>
          </div>
          <Link
            href="/contact"
            className="rounded-xl bg-white px-6 py-3 text-xs font-bold text-slate-900 hover:bg-indigo-50 transition-colors shadow-sm whitespace-nowrap"
          >
            Contact Concierge
          </Link>
        </div>
      </div>
    </div>
  );
}
