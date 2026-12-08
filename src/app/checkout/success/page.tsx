"use client";

import { useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useCartStore } from "@/store/cartStore";
import { CheckCircle2, ArrowRight, ShoppingBag } from "lucide-react";

function CheckoutSuccessContent() {
  const searchParams = useSearchParams();
  const paymentIntentId = searchParams.get("payment_intent");
  const redirectStatus = searchParams.get("redirect_status");
  const { clearCart } = useCartStore();

  useEffect(() => {
    // Clear the shopping cart upon reaching checkout success
    clearCart();
  }, [clearCart]);

  const isSuccess = !redirectStatus || redirectStatus === "succeeded";

  return (
    <div className="max-w-2xl mx-auto px-4 py-16 sm:py-24 text-center">
      <div className="rounded-3xl bg-white border border-slate-200/80 p-8 sm:p-12 shadow-sm space-y-6">
        <div className="w-16 h-16 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-10 h-10" />
        </div>

        <div className="space-y-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-emerald-600">
            Payment Confirmed
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900">
            Thank you for your order!
          </h1>
          <p className="text-sm sm:text-base text-slate-600 max-w-md mx-auto">
            Your transaction was processed securely. A confirmation email with tracking details will be sent shortly.
          </p>
        </div>

        {redirectStatus === "succeeded" && paymentIntentId && /^pi_[A-Za-z0-9_]{1,120}$/.test(paymentIntentId) && (
          <div className="rounded-xl bg-slate-50 border border-slate-200/60 p-4 text-xs text-slate-500 font-mono break-all text-left">
            <span className="font-semibold text-slate-700 block mb-1">
              Order tracking
            </span>
            <Link className="mt-1 block text-indigo-700 underline" href={`/orders/${paymentIntentId}`}>
              View order status
            </Link>
          </div>
        )}

        <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-center gap-3">
          <Link
            href="/"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-6 py-3.5 text-sm font-semibold text-white shadow-md hover:bg-slate-800 transition-colors"
          >
            <ShoppingBag className="w-4 h-4" />
            <span>Continue Shopping</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function CheckoutSuccessPage() {
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center">
      <Suspense
        fallback={
          <div className="text-center py-20">
            <p className="text-sm text-slate-500">Loading order confirmation...</p>
          </div>
        }
      >
        <CheckoutSuccessContent />
      </Suspense>
    </div>
  );
}
