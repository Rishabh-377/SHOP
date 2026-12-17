"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useCartStore } from "@/store/cartStore";
import { indianJurisdictions } from "@/lib/indian-jurisdictions";
import { formatMoney } from "@/lib/money";
import type { DemoSession } from "@/lib/public-demo/session";

export async function demoPost(operation: string, body: unknown) {
  const response = await fetch("/api/public-demo/" + operation, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "Demo unavailable.");
  return data;
}
type Quote = { quoteHash: string; subtotal: number; discount: number; shipping: number; tax: number; total: number; currency: string; domestic?: { taxable: number; components: Record<string, number> } };
const money = (amount: number) => formatMoney(amount, "inr");
export function DemoCheckout() {
  const { items, clearCart } = useCartStore();
  const [location, setLocation] = useState("27");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [order, setOrder] = useState<DemoSession["orders"][number] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const requestId = useRef<string | null>(null);
  const cart = JSON.stringify(items.map(({ product, quantity }) => ({ productId: product.id, quantity })));
  const destination = { country: "IN" as const, state: location, postalCode: location === "27" ? "400001" : "560001" };
  useEffect(() => {
    let cancelled = false;
    setQuote(null); setError(""); requestId.current = null;
    if (cart !== "[]") {
      const dest = { country: "IN", state: location, postalCode: location === "27" ? "400001" : "560001" };
      void demoPost("quote", { items: JSON.parse(cart), destination: dest }).then(data => {
        if (!cancelled) setQuote(data);
      }).catch((err: Error) => { if (!cancelled) setError(err.message); });
    }
    return () => { cancelled = true; };
  }, [cart, location]);
  async function submit() {
    if (!quote || busy) return;
    setBusy(true); setError("");
    try {
      requestId.current ??= crypto.randomUUID();
      const data = await demoPost("checkout", { items: JSON.parse(cart), destination, quoteHash: quote.quoteHash, requestId: requestId.current });
      setOrder(data.session.orders.find((o: DemoSession["orders"][number]) => o.requestId === requestId.current));
      clearCart();
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }
  return <main className="mx-auto w-full max-w-2xl px-6 py-16 space-y-6">
    <p className="text-xs font-semibold uppercase tracking-widest">Public demonstration</p>
    <h1 className="text-4xl font-semibold">Simulated checkout</h1>
    <p>Demo checkout supports up to eight products and ten units each.</p>
    <p>No payment is collected. GST and delivery amounts are illustrative. No invoice is issued.</p>
    {order ? <section role="status" className="space-y-3">
      <h2 className="text-2xl">Demo order confirmed</h2><p>Reference {order.id.slice(0, 8)} · {money(order.total)}</p>
      <Link className="underline" href="/demo/orders">Track demo orders</Link>
    </section> : items.length === 0 ? <p>Your cart is empty. <Link className="underline" href="/#catalog">Browse catalog</Link></p> : <>
      <label className="block">Illustrative delivery location
        <select className="block border p-3 mt-2" value={location} onChange={e => setLocation(e.target.value)}>
          {["27", "29"].map(code => <option key={code} value={code}>{indianJurisdictions[code as "27" | "29"]} · {code === "27" ? "400001" : "560001"}</option>)}
        </select>
      </label>
      {quote && <dl className="space-y-2">
        {[["Subtotal", quote.subtotal], ["Discount", quote.discount], ["Delivery", quote.shipping], ["Illustrative GST", quote.tax], ["Total", quote.total]].map(([label, value]) =>
          <div className="flex justify-between" key={label}><dt>{label}</dt><dd>{money(Number(value))}</dd></div>)}
      </dl>}
      {quote?.domestic && <section aria-label="Illustrative GST breakdown">
        <h2 className="font-semibold">Illustrative GST breakdown</h2>
        <dl className="space-y-1">
          <div className="flex justify-between"><dt>Taxable value</dt><dd>{money(quote.domestic.taxable)}</dd></div>
          {["cgst", "sgst", "utgst", "igst"].filter(key => (quote.domestic?.components[key] ?? 0) > 0).map(key =>
            <div className="flex justify-between" key={key}><dt>{key.toUpperCase()}</dt><dd>{money(quote.domestic!.components[key])}</dd></div>)}
        </dl>
      </section>}
      <button type="button" className="rounded-full bg-black px-6 py-3 text-white disabled:opacity-50" disabled={!quote || busy} onClick={() => void submit()}>Place simulated order</button>
    </>}
    {error && <p role="alert">{error}</p>}
  </main>;
}
