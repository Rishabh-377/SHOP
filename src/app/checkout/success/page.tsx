"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useCartStore } from "@/store/cartStore";

const messages = {
  OPEN: ["Payment pending", "We are waiting for verified payment confirmation."],
  EXPIRY_PENDING: ["Stock hold expired", "We are checking the payment outcome. Wait before paying again."],
  PAID: ["Payment confirmed", "Your order was recorded."],
  FAILED: ["Payment attempt failed", "You can return to checkout and retry this payment."],
  CANCELLED: ["Payment cancelled", "You can return to checkout and start a new payment."],
  RECONCILE: ["Payment under review", "Do not pay again. Contact support with your payment reference."],
  UNKNOWN: ["Payment status unavailable", "Return to the browser that started checkout or contact support."],
} as const;

function CheckoutResult() {
  const search = useSearchParams();
  const reference = search.get("payment_reference") ?? search.get("payment_intent");
  const [status, setStatus] = useState<keyof typeof messages>("UNKNOWN");

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has("payment_intent_client_secret")) {
      url.searchParams.delete("payment_intent_client_secret");
      window.history.replaceState(null, "", url);
    }
    if (!reference || !/^(?:pi_[A-Za-z0-9_]{1,120}|rz_[a-f0-9]{64})$/.test(reference)) return;

    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let remaining = 20;

    async function updateStatus() {
      try {
        const response = await fetch(`/orders/${reference}/status`, { cache: "no-store" });
        const result = response.ok ? (await response.json()).status as keyof typeof messages : "UNKNOWN";
        if (!active) return;
        setStatus(result);
        const saved = JSON.parse(sessionStorage.getItem("shop-checkout-payment") ?? "null");
        if (saved?.reference === reference && (result === "PAID" || result === "CANCELLED")) {
          sessionStorage.removeItem("shop-checkout-attempt");
          sessionStorage.removeItem("shop-checkout-payment");
          if (reference?.startsWith("rz_")) sessionStorage.removeItem("shop-razorpay-attempt");
          const store = useCartStore.getState();
          const currentCart = JSON.stringify(store.items.map(({ product, quantity }) => ({ productId: product.id, quantity })));
          if (result === "PAID" && saved.cart === currentCart) {
            store.clearCart();
            sessionStorage.removeItem("shop-coupon");
          }
        }
        if ((result === "OPEN" || result === "EXPIRY_PENDING") && --remaining > 0) timer = setTimeout(updateStatus, 2500);
      } catch {
        if (active) setStatus("UNKNOWN");
      }
    }
    updateStatus();
    return () => { active = false; clearTimeout(timer); };
  }, [reference]);

  return (
    <div className="max-w-2xl mx-auto px-4 py-16 text-center">
      <section className="rounded-3xl border bg-white p-8 space-y-5">
        <h1 className="text-3xl font-bold">{messages[status][0]}</h1>
        <p role="status" className="text-slate-600">{messages[status][1]}</p>
        {status === "PAID" && reference &&
          <Link className="block text-indigo-700 underline" href={`/orders/${reference}`}>View order status</Link>}
        {status === "RECONCILE" && <p className="break-all">{reference}</p>}
        {(status === "OPEN" || status === "EXPIRY_PENDING") && <button className="underline" onClick={() => window.location.reload()}>Refresh status</button>}
        {(status === "FAILED" || status === "CANCELLED") &&
          <Link className="block underline" href="/checkout">Return to checkout</Link>}
        <Link className="block underline" href="/">Continue shopping</Link>
      </section>
    </div>
  );
}

export default function CheckoutSuccessPage() {
  return <Suspense fallback={<p>Checking payment status…</p>}><CheckoutResult /></Suspense>;
}
