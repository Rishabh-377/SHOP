"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import type { DemoExamples } from "@/lib/public-demo/examples";
import type { DemoSession } from "@/lib/public-demo/session";
import { formatMoney } from "@/lib/money";
import { demoPost } from "./DemoCheckout";
export function DemoShowcase({ section, metrics, examples }: { section: string; metrics?: { products: number; categories: number }; examples?: DemoExamples }) {
  const [session, setSession] = useState<DemoSession | null>(null);
  const [error, setError] = useState("");
  const [name, setName] = useState("Studio Store");
  const [tagline, setTagline] = useState("Good things for everyday.");
  const [palette, setPalette] = useState("original");
  useEffect(() => {
    if (section !== "orders") return;
    let cancelled = false;
    void demoPost("session", {}).then(data => { if (!cancelled) setSession(data.session); })
      .catch((err: Error) => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, [section]);
  async function saveBrand() {
    try {
      await demoPost("brand", { name, tagline, palette });
      window.location.assign("/");
    } catch (err) { setError((err as Error).message); }
  }
  return <main className="mx-auto w-full max-w-3xl px-6 py-16 space-y-6">
    <p className="text-xs font-semibold uppercase tracking-widest">Public demonstration</p>
    <nav className="flex flex-wrap gap-4" aria-label="Demo tools">
      <Link prefetch={false} className="underline" href="/demo/orders">My demo orders</Link>
      <Link prefetch={false} className="underline" href="/demo/merchant">Merchant showcase</Link>
      <Link prefetch={false} className="underline" href="/demo/brand">Try branding</Link>
    </nav>
    {section === "orders" && <><h1 className="text-4xl font-semibold">My demo orders</h1>
      <p>Only orders from this browser session appear here. All tracking stages are illustrative.</p>
      {session?.orders.length === 0 && <p>No simulated orders yet.</p>}
      <button type="button" className="underline" onClick={() => {
        void demoPost("reset", {}).then(data => setSession(data.session)).catch((err: Error) => setError(err.message));
      }}>Clear my demo session</button>
      {session?.orders.map(order => <article className="border p-4 space-y-2" key={order.id}>
        <h2>Demo {order.id.slice(0, 8)}</h2><p>{new Date(order.createdAt).toLocaleString()}</p>
        <p>{order.lines.map(line => line.quantity + " × " + line.title).join(", ")}</p>
        <p>{formatMoney(order.total, "inr")} · Confirmed → Preparing (sample tracking)</p>
      </article>)}</>}
    {section === "merchant" && <><h1 className="text-4xl font-semibold">Merchant showcase</h1>
      <p>Read-only sample dashboard. Reporting examples are fictional and do not represent real transactions.</p>
      <div className="grid grid-cols-2 gap-4">
        <article className="border p-4"><h2>Active products</h2><p className="text-3xl">{metrics?.products}</p></article>
        <article className="border p-4"><h2>Categories</h2><p className="text-3xl">{metrics?.categories}</p></article>
      </div>
      <h2 className="text-2xl">Sample reporting</h2>
      <p>{examples?.notice}</p>
      {examples?.orders.map(order => <p key={order.reference}>{order.reference} · {order.customer} · {formatMoney(order.amount, order.currency)} · {order.fulfillment}</p>)}
      {examples?.refunds.map(refund => <p key={refund.reference}>{refund.reference} · {refund.order} · {formatMoney(refund.amount, refund.currency)} · {refund.status}</p>)}
      <p>Inventory and refund controls are unavailable in this public demonstration.</p>
    </>}
    {section === "brand" && <><h1 className="text-4xl font-semibold">Try storefront branding</h1>
      <p>Changes apply only to this browser for up to two hours.</p>
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); void saveBrand(); }}>
        <label className="block">Store name<input className="block border p-2" required minLength={2} maxLength={40} value={name} onChange={e => setName(e.target.value)} /></label>
        <label className="block">Tagline<input className="block border p-2" required minLength={2} maxLength={80} value={tagline} onChange={e => setTagline(e.target.value)} /></label>
        <label className="block">Palette<select className="block border p-2" value={palette} onChange={e => setPalette(e.target.value)}>
          <option value="original">Original</option><option value="sage">Sage</option><option value="sand">Sand</option>
        </select></label>
        <button className="rounded-full bg-black px-6 py-3 text-white">Preview in my browser</button>
      </form></>}
    {error && <p role="alert">{error}</p>}
  </main>;
}
