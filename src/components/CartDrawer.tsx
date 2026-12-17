"use client";

import { catalogImage } from "@/lib/catalog-images";
import { useModalFocus } from "@/components/storefront/useModalFocus";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useCartStore } from "@/store/cartStore";
import { formatMoney } from "@/lib/money";
import {
  X,
  Plus,
  Minus,
  Trash2,
  ArrowRight,
  ShoppingBag,
  Tag,
  CheckCircle2,
} from "lucide-react";

export function CartDrawer() {
  const [isMounted, setIsMounted] = useState(false);
  const [couponCode, setCouponCode] = useState("");
  const [couponLoading, setCouponLoading] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    discountAmountInCents: number;
    cartKey: string;
  } | null>(null);
  const [couponError, setCouponError] = useState("");

  const {
    items,
    isOpen,
    closeCart,
    updateQuantity,
    removeItem,
    getSubtotalInCents,
  } = useCartStore();

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const drawer = useRef<HTMLElement>(null);
  useModalFocus(drawer, isMounted && isOpen, closeCart);
  if (!isMounted) return null;

  const currencies = new Set(items.map(({ product }) => product.currency ?? "usd"));
  const cartCurrency = currencies.size === 1 ? [...currencies][0] : null;
  const subtotalInCents = getSubtotalInCents();
  const cartLines = items.map(({ product, quantity }) => ({ productId: product.id, quantity }));
  const cartKey = JSON.stringify(cartLines);
  const discountInCents = appliedCoupon?.cartKey === cartKey ? appliedCoupon.discountAmountInCents : 0;
  const grandTotalInCents = Math.max(0, subtotalInCents - discountInCents);

  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!couponCode.trim()) return;

    setCouponLoading(true);
    setCouponError("");

    try {
      const res = await fetch("/api/coupons/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: couponCode,
          items: cartLines,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.valid) {
        setCouponError(data.error || "Invalid coupon code");
      } else {
        setAppliedCoupon({
          code: data.code,
          discountAmountInCents: data.discountAmountInCents,
          cartKey,
        });
        sessionStorage.setItem("shop-coupon", data.code);
        setCouponCode("");
      }
    } catch {
      setCouponError("Could not verify coupon.");
    } finally {
      setCouponLoading(false);
    }
  };

  return (
    <>
      {/* Backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm shop-page-enter" aria-hidden="true"
          onClick={closeCart}
        />
      )}

      {/* Slide-out Drawer */}
      <aside ref={drawer} role="dialog" aria-modal={isOpen || undefined} tabIndex={-1}
        className={`shop-dialog fixed top-0 right-0 z-50 h-full w-full max-w-md bg-[var(--shop-paper)] shadow-2xl transition-transform duration-300 ease-in-out flex flex-col ${
          isOpen ? "translate-x-0" : "translate-x-full"
        }`}
        aria-label="Shopping Cart Drawer"
        aria-hidden={!isOpen}
        inert={!isOpen}
      >
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-slate-200/80 px-6 py-4">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-5 h-5 text-[var(--shop-ink)]" />
            <h2 className="text-base font-bold text-slate-900">Your Cart</h2>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
              {items.reduce((sum, item) => sum + item.quantity, 0)}
            </span>
          </div>
          <button
            type="button"
            onClick={closeCart}
            aria-label="Close shopping cart"
            className="rounded-full p-2 text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Items List */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center space-y-4 py-12">
              <div className="w-16 h-16 rounded-full bg-slate-100 flex items-center justify-center text-slate-300">
                <ShoppingBag className="w-8 h-8" />
              </div>
              <div>
                <p className="text-base font-bold text-slate-900">Your cart is empty</p>
                <p className="text-xs text-slate-500 mt-1">Discover precision goods to fill your cart.</p>
              </div>
              <button
                type="button"
                onClick={closeCart}
                className="rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Explore Products
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {items.map(({ product, quantity }) => (
                <div key={product.id} className="py-4 flex gap-4">
                  <div className="relative h-20 w-20 rounded-xl bg-slate-100 overflow-hidden border border-slate-200/60 flex-shrink-0">
                    <Image
                      src={catalogImage("", product.imageUrl)}
                      alt={product.title}
                      fill
                      sizes="80px"
                      className="object-cover object-center"
                    />
                  </div>

                  <div className="flex flex-1 flex-col justify-between">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-xs font-bold text-slate-900 line-clamp-2">
                        {product.title}
                      </h4>
                      <button
                        type="button"
                        onClick={() => removeItem(product.id)}
                        className="text-slate-400 hover:text-red-600 transition-colors p-1"
                        aria-label={`Remove ${product.title}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between mt-3">
                      <div className="flex items-center rounded-lg border border-slate-200 bg-white">
                        <button
                          type="button"
                          aria-label={`Decrease quantity for ${product.title}`}
                          onClick={() => updateQuantity(product.id, quantity - 1)}
                          className="p-1 text-slate-500 hover:text-slate-900"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span key={quantity} className="shop-quantity w-7 text-center text-xs font-bold text-slate-900" aria-live="polite">
                          {quantity}
                        </span>
                        <button
                          type="button"
                          aria-label={`Increase quantity for ${product.title}`}
                          onClick={() => updateQuantity(product.id, quantity + 1)}
                          className="p-1 text-slate-500 hover:text-slate-900"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <span className="text-xs font-extrabold text-slate-900">
                        {formatMoney(product.priceInCents * quantity, product.currency ?? "usd")}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer Checkout Summary */}
        {items.length > 0 && (
          <div className="border-t border-slate-200/80 bg-slate-50/70 p-6 space-y-4">
            {/* Coupon Code Input */}
            {cartCurrency === "inr" ? <p className="text-xs">Apply a coupon at checkout after checking delivery.</p> :
            <form onSubmit={handleApplyCoupon} className="space-y-1.5">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Tag className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                    placeholder="Coupon code (e.g. WELCOME10)"
                    className="w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 py-2 text-xs font-semibold text-slate-900 uppercase placeholder:normal-case placeholder:font-normal focus:border-indigo-600 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={couponLoading || !couponCode.trim()}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {couponLoading ? "..." : "Apply"}
                </button>
              </div>

              {couponError && <p className="text-[11px] font-semibold text-red-600">{couponError}</p>}

              {appliedCoupon && (
                <div className="flex items-center justify-between text-xs bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                  <span className="flex items-center gap-1 font-bold">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    Coupon &apos;{appliedCoupon.code}&apos; applied
                  </span>
                  <button
                    type="button"
                    onClick={() => { setAppliedCoupon(null); sessionStorage.removeItem("shop-coupon"); }}
                    className="text-[11px] underline hover:text-emerald-950"
                  >
                    Remove
                  </button>
                </div>
              )}
            </form>}

            {/* Calculations Breakdown */}
            <div className="space-y-1.5 text-xs text-slate-600">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span className="font-semibold text-slate-900">{cartCurrency ? formatMoney(subtotalInCents, cartCurrency) : "Mixed currencies"}</span>
              </div>

              {appliedCoupon && (
                <div className="flex justify-between text-emerald-600 font-semibold">
                  <span>Promotional Discount</span>
                  <span>-{cartCurrency ? formatMoney(discountInCents, cartCurrency) : "Mixed currencies"}</span>
                </div>
              )}

              <div className="flex justify-between">
                <span>Estimated Shipping</span>
                <span className="font-semibold text-emerald-600">
                  {cartCurrency === "inr" ? "Check PIN at checkout" : "FREE"}
                </span>
              </div>

              <div className="pt-2 border-t border-slate-200 flex justify-between text-sm font-extrabold text-slate-900">
                <span>{cartCurrency === "inr" ? "Before shipping and any additional tax" : "Estimated Total"}</span>
                <span className="text-base text-[var(--shop-ink)]">{cartCurrency ? formatMoney(grandTotalInCents, cartCurrency) : "Mixed currencies"}</span>
              </div>
            </div>

            {/* Checkout Action Button */}
            <Link
              href="/checkout"
              onClick={closeCart}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-slate-900 py-3.5 px-6 text-sm font-bold text-white shadow-md hover:bg-slate-800 transition-all active:scale-[0.99]"
            >
              <span>Proceed to Checkout</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        )}
      </aside>
    </>
  );
}
