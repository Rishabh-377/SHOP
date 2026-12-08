"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Elements } from "@stripe/react-stripe-js";
import { useCartStore } from "@/store/cartStore";
import { getStripe } from "@/lib/stripeClient";
import { formatPrice } from "@/lib/utils";
import { CheckoutPaymentForm } from "@/components/CheckoutPaymentForm";
import { ShoppingBag, ArrowLeft, Loader2, ShieldCheck } from "lucide-react";

export default function CheckoutPage() {
  const [isMounted, setIsMounted] = useState(false);
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [verifiedTotal, setVerifiedTotal] = useState<number | null>(null);
  const [isInitializing, setIsInitializing] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);

  const { items, getSubtotalInCents } = useCartStore();

  useEffect(() => {
    setIsMounted(true);
  }, []);

  // Fetch clientSecret from /api/checkout once cart items are loaded
  useEffect(() => {
    if (!isMounted || items.length === 0) return;

    let isSubscribed = true;

    async function initCheckout() {
      try {
        setIsInitializing(true);
        setInitError(null);

        const response = await fetch("/api/checkout", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            items: items.map((item) => ({
              productId: item.product.id,
              quantity: item.quantity,
            })),
          }),
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "Failed to initialize payment session");
        }

        if (isSubscribed) {
          setClientSecret(data.clientSecret);
          setVerifiedTotal(data.totalAmount);
        }
      } catch (err: any) {
        if (isSubscribed) {
          console.error("Checkout initialization failed:", err);
          setInitError(err.message || "Failed to contact payment gateway");
        }
      } finally {
        if (isSubscribed) {
          setIsInitializing(false);
        }
      }
    }

    initCheckout();

    return () => {
      isSubscribed = false;
    };
  }, [isMounted, items]);

  if (!isMounted) {
    return null;
  }

  // Handle empty cart state
  if (items.length === 0) {
    return (
      <div className="min-h-[80vh] flex flex-col items-center justify-center px-4 py-16 text-center">
        <div className="w-16 h-16 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mb-4">
          <ShoppingBag className="w-8 h-8" />
        </div>
        <h1 className="text-2xl font-bold text-slate-900">Your cart is empty</h1>
        <p className="mt-2 text-sm text-slate-500 max-w-sm">
          Please add items to your cart before proceeding to checkout.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-slate-800 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Return to Catalog</span>
        </Link>
      </div>
    );
  }

  const estimatedSubtotal = verifiedTotal ?? getSubtotalInCents();

  return (
    <div className="min-h-screen bg-slate-50 py-8 sm:py-12">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Navigation Breadcrumb */}
        <div className="mb-8">
          <Link
            href="/"
            className="inline-flex items-center text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors"
          >
            <ArrowLeft className="w-4 h-4 mr-1.5" />
            <span>Continue Shopping</span>
          </Link>
          <h1 className="mt-3 text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
            Secure Checkout
          </h1>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          {/* Left Column (Span 7): Shipping & Stripe Elements */}
          <div className="lg:col-span-7 space-y-6">
            {isInitializing ? (
              <div className="rounded-2xl border border-slate-200/80 bg-white p-12 text-center shadow-sm">
                <Loader2 className="w-8 h-8 animate-spin mx-auto text-indigo-600 mb-4" />
                <h3 className="text-base font-semibold text-slate-900">
                  Setting up secure payment...
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Connecting directly to Stripe Elements
                </p>
              </div>
            ) : initError ? (
              <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-red-700 shadow-sm">
                <h3 className="text-base font-bold">Checkout Initialization Error</h3>
                <p className="text-sm mt-1">{initError}</p>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="mt-4 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 transition-colors"
                >
                  Retry
                </button>
              </div>
            ) : clientSecret ? (
              /* CRITICAL: Only mount Elements & PaymentElement once clientSecret is ready */
              <Elements
                stripe={getStripe()}
                options={{
                  clientSecret,
                  appearance: {
                    theme: "stripe",
                    variables: {
                      colorPrimary: "#4f46e5",
                      colorBackground: "#ffffff",
                      colorText: "#0f172a",
                      colorDanger: "#ef4444",
                      fontFamily: "system-ui, sans-serif",
                      borderRadius: "12px",
                    },
                  },
                }}
              >
                <CheckoutPaymentForm totalAmountInCents={estimatedSubtotal} />
              </Elements>
            ) : null}
          </div>

          {/* Right Column (Span 5): Order Summary */}
          <div className="lg:col-span-5">
            <div className="sticky top-24 rounded-2xl border border-slate-200/80 bg-white p-6 sm:p-8 shadow-sm space-y-6">
              <h2 className="text-lg font-bold text-slate-900 pb-4 border-b border-slate-100">
                Order Summary ({items.reduce((acc, i) => acc + i.quantity, 0)} items)
              </h2>

              {/* Items List */}
              <ul className="divide-y divide-slate-100 max-h-[320px] overflow-y-auto pr-1">
                {items.map(({ product, quantity }) => (
                  <li key={product.id} className="py-3.5 flex items-center gap-4">
                    <div className="relative h-16 w-16 flex-shrink-0 rounded-xl bg-slate-100 overflow-hidden border border-slate-200/60">
                      <Image
                        src={product.imageUrl}
                        alt={product.title}
                        fill
                        sizes="64px"
                        className="object-cover object-center"
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="text-sm font-semibold text-slate-900 truncate">
                        {product.title}
                      </h4>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Qty: {quantity} &times; {formatPrice(product.priceInCents)}
                      </p>
                    </div>
                    <div className="text-sm font-bold text-slate-900">
                      {formatPrice(product.priceInCents * quantity)}
                    </div>
                  </li>
                ))}
              </ul>

              {/* Calculations Breakdown */}
              <div className="space-y-3 pt-4 border-t border-slate-100 text-sm">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span className="font-semibold text-slate-900">
                    {formatPrice(estimatedSubtotal)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Standard Shipping</span>
                  <span className="font-semibold text-emerald-600">FREE</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Estimated Tax</span>
                  <span className="font-semibold text-slate-900">$0.00</span>
                </div>
                <div className="pt-3 border-t border-slate-100 flex justify-between text-base font-extrabold text-slate-900">
                  <span>Total Due</span>
                  <span className="text-xl text-indigo-600">
                    {formatPrice(estimatedSubtotal)}
                  </span>
                </div>
              </div>

              {/* Security Badge */}
              <div className="rounded-xl bg-slate-50 p-4 border border-slate-100 flex items-center gap-3">
                <ShieldCheck className="w-5 h-5 text-emerald-600 flex-shrink-0" />
                <p className="text-xs text-slate-600 leading-relaxed">
                  Guaranteed safe checkout powered by Stripe Elements. 256-bit encryption.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
