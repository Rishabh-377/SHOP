"use client";

import { catalogImage } from "@/lib/catalog-images";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Elements } from "@stripe/react-stripe-js";
import { useCartStore } from "@/store/cartStore";
import { getStripe } from "@/lib/stripeClient";
import { formatMoney } from "@/lib/money";
import { indianJurisdictions, pinPattern } from "@/lib/indian-jurisdictions";
import { getSavedShippingAddresses } from "@/app/actions/customer";
import { RazorpayCheckout } from "@/components/RazorpayCheckout";
import { CheckoutPaymentForm } from "@/components/CheckoutPaymentForm";
import { ShoppingBag, ArrowLeft, Loader2, ShieldCheck } from "lucide-react";

interface Quote {
  items: Array<{ productId: string; priceInCents: number; quantity: number }>;
  subtotal: number;
  discount: number;
  total: number;
  quoteHash: string;
  currency?: string;
  shipping: number;
  tax: number;
  domestic?: { inclusive: boolean; taxable: number; components: Record<string, number>; estimatedDays: [number, number] };
}

export default function CheckoutClient() {
  const razorpaySandbox = process.env.NEXT_PUBLIC_SHOP_RAZORPAY_SANDBOX === "1";
  const indiaDemo = process.env.NEXT_PUBLIC_SHOP_INDIA_DEMO === "1";
  const paymentDisabled = process.env.NEXT_PUBLIC_SHOP_DISABLE_PAYMENTS === "1";
  const [isMounted, setIsMounted] = useState(false);
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [couponCode, setCouponCode] = useState("");
  const [couponDraft, setCouponDraft] = useState("");
  const [isInitializing, setIsInitializing] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [heldUntil, setHeldUntil] = useState<string | null>(null);
  const [paymentReference, setPaymentReference] = useState<string | null>(null);
  const [holdExpired, setHoldExpired] = useState(false);
  const [notice, setNotice] = useState(false);
  const lock = useRef(false);
  const { items, getSubtotalInCents } = useCartStore();
  const [destination, setDestination] = useState<{ country: "IN"; state: string; postalCode: string }>();
  const [addresses, setAddresses] = useState<Awaited<ReturnType<typeof getSavedShippingAddresses>>>([]);
  const [addressId, setAddressId] = useState("");
  const demoRequest = useRef<{ quote: string; address: string; id: string } | null>(null);
  const currencies = new Set(items.map(({ product }) => product.currency ?? "usd"));
  const moneyMismatch = currencies.size > 1;
  const india = currencies.has("inr");
  const cart = JSON.stringify(items.map(({ product, quantity }) => ({ productId: product.id, quantity })));

  useEffect(() => {
    const saved = sessionStorage.getItem("shop-coupon") ?? "";
    setCouponCode(saved);
    setCouponDraft(saved);
    try {
      const savedPayment = JSON.parse(sessionStorage.getItem("shop-checkout-payment") ?? "null");
      if (savedPayment?.reference) setPaymentReference(savedPayment.reference);
    } catch {
      sessionStorage.removeItem("shop-checkout-payment");
    }
    setIsMounted(true);
  }, []);

  useEffect(() => {
    if (india && indiaDemo) void getSavedShippingAddresses("IN").then(setAddresses).catch(() => setAddresses([]));
  }, [india, indiaDemo]);

  useEffect(() => {
    if (!isMounted || cart === "[]") return;
    let disposed = false;
    setClientSecret(null);
    setQuote(null);
    setInitError(null);
    if ((india && !destination) || moneyMismatch) return;
    try {
      const saved = JSON.parse(sessionStorage.getItem("shop-checkout-attempt") ?? "null");
      if (!india && saved?.cart === cart && saved.couponCode === couponCode && saved.quote) {
        setQuote(saved.quote);
        return;
      }
    } catch {
      sessionStorage.removeItem("shop-checkout-attempt");
    }
    async function requestQuote() {
      const response = await fetch("/api/cart/verify", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: JSON.parse(cart), couponCode: couponCode || undefined, destination: india ? destination : undefined }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not review checkout.");
      return data as Quote;
    }
    requestQuote().then((data) => {
      if (!disposed) setQuote(data);
    }).catch((error: Error) => {
      if (!disposed) setInitError(error.message);
    });
    return () => { disposed = true; };
  }, [isMounted, cart, couponCode, destination, india, moneyMismatch]);

  useEffect(() => {
    if (!heldUntil) return;
    const timer = setTimeout(() => {
      setHoldExpired(true);
      setClientSecret(null);
      setInitError("Your stock hold expired. Check payment status before starting again.");
    }, Math.max(0, Date.parse(heldUntil) - Date.now()));
    return () => clearTimeout(timer);
  }, [heldUntil]);

  async function startPayment() {
    if (!quote || india || razorpaySandbox || lock.current) return;
    lock.current = true;
    setIsInitializing(true);
    setNotice(false);
    setInitError(null);
    try {
      const saved = JSON.parse(sessionStorage.getItem("shop-checkout-attempt") ?? "null");
      const attemptId = saved?.hash === quote.quoteHash ? saved.id : crypto.randomUUID();
      sessionStorage.setItem("shop-checkout-attempt", JSON.stringify({ hash: quote.quoteHash, id: attemptId, cart, couponCode, quote }));
      const response = await fetch("/api/checkout", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: JSON.parse(cart), couponCode: couponCode || undefined, quoteHash: quote.quoteHash, attemptId,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (data.restartAllowed) {
          sessionStorage.removeItem("shop-checkout-attempt");
          sessionStorage.removeItem("shop-checkout-payment");
          window.location.reload();
          return;
        }
        if (data.paymentIntentId) setPaymentReference(data.paymentIntentId);
        if (data.quote) {
          sessionStorage.removeItem("shop-checkout-attempt");
          setQuote(data.quote);
          setNotice(true);
          return;
        }
        throw new Error(data.error || "Unable to initialize payment.");
      }
      sessionStorage.setItem("shop-checkout-payment", JSON.stringify({ reference: data.paymentIntentId, cart }));
      const currentCart = JSON.stringify(useCartStore.getState().items.map(
        ({ product, quantity }) => ({ productId: product.id, quantity }),
      ));
      if (currentCart === cart) {
        setPaymentReference(data.paymentIntentId);
        setHeldUntil(data.reservationExpiresAt);
        setClientSecret(data.clientSecret);
      }
    } catch (error) {
      setInitError(error instanceof Error ? error.message : "Unable to initialize payment.");
    } finally {
      lock.current = false;
      setIsInitializing(false);
    }
  }

  async function placeDemoOrder() {
    if (!indiaDemo || !quote?.domestic || !addressId || lock.current) return;
    lock.current = true;
    setIsInitializing(true);
    setInitError(null);
    try {
      if (demoRequest.current?.quote !== quote.quoteHash || demoRequest.current.address !== addressId) {
        demoRequest.current = { quote: quote.quoteHash, address: addressId, id: crypto.randomUUID() };
      }
      const response = await fetch("/api/checkout/demo-india", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: JSON.parse(cart), couponCode: couponCode || undefined, addressId,
          quoteHash: quote.quoteHash, requestId: demoRequest.current.id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not complete the synthetic order.");
      useCartStore.getState().clearCart();
      sessionStorage.removeItem("shop-coupon");
      window.location.assign(`/orders/${encodeURIComponent(result.id)}`);
    } catch (error) {
      setInitError(error instanceof Error ? error.message : "Could not complete the synthetic order.");
    } finally {
      lock.current = false;
      setIsInitializing(false);
    }
  }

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
        <p className="mt-2 text-sm text-[var(--shop-ink)] max-w-sm">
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

  const estimatedSubtotal = quote?.subtotal ?? getSubtotalInCents();
  const total = quote?.total ?? estimatedSubtotal;
  const currency = quote?.currency ?? (india ? "inr" : "usd");
  const summaryPrice = (amount: number) => moneyMismatch ? "Mixed currencies" : formatMoney(amount, currency);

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
            {india && <section className="space-y-4 rounded-2xl border bg-white p-6">
              <h2 className="text-lg font-semibold">Delivery in India</h2>
              {indiaDemo && <label className="grid gap-1">Saved Indian address
                <select className="rounded border p-2" value={addressId} onChange={event => {
                  const id = event.target.value;
                  const address = addresses.find(entry => entry.id === id);
                  setQuote(null);
                  setAddressId(id);
                  setDestination(address ? { country: "IN", state: address.state, postalCode: address.postalCode } : undefined);
                }}>
                  <option value="">Choose an address</option>
                  {addresses.map(address => <option key={address.id} value={address.id}>{address.name} · {address.city} {address.postalCode}</option>)}
                </select>
              </label>}
              {indiaDemo && <Link href="/account/addresses" className="text-sm underline">Manage saved Indian addresses</Link>}
              {!addressId && <form aria-label="Indian delivery quote" className="grid gap-3 sm:grid-cols-2" onSubmit={event => {
                event.preventDefault();
                const fields = new FormData(event.currentTarget);
                const postalCode = String(fields.get("postalCode") ?? "").trim();
                if (!pinPattern.test(postalCode)) { setInitError("Enter a six-digit Indian PIN."); return; }
                setQuote(null);
                setDestination({ country: "IN", state: String(fields.get("state")), postalCode });
              }}>
                <label className="grid gap-1">State or union territory<select name="state" required className="rounded border p-2">
                  <option value="">Select</option>
                  {Object.entries(indianJurisdictions).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                </select></label>
                <label className="grid gap-1">PIN code<input className="rounded border p-2" name="postalCode" inputMode="numeric" autoComplete="postal-code" maxLength={6} required /></label>
                <button className="rounded bg-slate-900 px-4 py-2 font-semibold text-white">Check delivery</button>
              </form>}
              {initError && <p role="alert" className="text-sm text-red-800">{initError}</p>}
              {quote?.domestic && <p role="status">Estimated delivery {quote.domestic.estimatedDays.join("–")} working days</p>}
              {!razorpaySandbox || indiaDemo ? <p className="text-sm">{indiaDemo ? "Synthetic checkout. No funds are collected." : "Online INR payments are currently unavailable."}</p>
                : quote?.domestic && destination && !moneyMismatch && <RazorpayCheckout cart={cart} couponCode={couponCode}
                    quoteHash={quote.quoteHash} destination={destination} onRequote={value => setQuote(value as Quote)} />}
              {indiaDemo && <button type="button" className="rounded bg-slate-900 px-4 py-2 text-white disabled:opacity-50"
                onClick={placeDemoOrder} disabled={!addressId || !quote?.domestic || isInitializing}>
                {isInitializing ? "Placing demo order…" : "Place synthetic order"}
              </button>}
            </section>}
            {moneyMismatch && <p role="alert" className="rounded border bg-white p-5">Remove products in a different currency before checking out.</p>}
            {!india && !moneyMismatch && (isInitializing ?(
              <div className="rounded-2xl border border-slate-200/80 bg-white p-12 text-center shadow-sm">
                <Loader2 className="w-8 h-8 animate-spin mx-auto text-indigo-600 mb-4" />
                <h3 className="text-base font-semibold text-slate-900">
                  Setting up secure payment...
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Connecting directly to Stripe Elements
                </p>
              </div>
            ) : initError && !quote ? (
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
                {heldUntil && <p className="mb-3 text-sm">Stock held until {new Date(heldUntil).toLocaleTimeString()}.</p>}
                <CheckoutPaymentForm totalAmountInCents={total} />
              </Elements>
            ) : (
              <div className="rounded-2xl border bg-white p-6 space-y-4">
                {notice && <p role="status">Prices changed. Review the updated total before continuing.</p>}
                {initError && <p role="alert">{initError}</p>}
                {initError && paymentReference && (
                  <Link className="block underline" href={`/checkout/success?payment_intent=${encodeURIComponent(paymentReference)}`}>
                    Check payment status
                  </Link>
                )}
                {paymentDisabled && <p role="status" className="mb-3 text-sm text-slate-600">Online payment is unavailable in this local store. You can review your cart and discounts.</p>}
                <button type="button" disabled={paymentDisabled || !quote || holdExpired} onClick={startPayment}
                  className="rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">
                  {paymentDisabled ? "Payment unavailable" : quote ? "Continue to payment" : "Calculating total…"}
                </button>
              </div>
            ))}
          </div>

          {/* Right Column (Span 5): Order Summary */}
          <div className="lg:col-span-5">
            <div className="sticky top-24 rounded-2xl border border-slate-200/80 bg-white p-6 sm:p-8 shadow-sm space-y-6">
              <h2 className="text-lg font-bold text-slate-900 pb-4 border-b border-slate-100">
                Order Summary ({items.reduce((acc, i) => acc + i.quantity, 0)} items)
              </h2>

              {/* Items List */}
              <ul className="divide-y divide-slate-100 max-h-[320px] overflow-y-auto pr-1">
                {items.map(({ product, quantity }) => {
                  const unitPrice = quote?.items.find((item) => item.productId === product.id)?.priceInCents ?? product.priceInCents;
                  return (
                  <li key={product.id} className="py-3.5 flex items-center gap-4">
                    <div className="relative h-16 w-16 flex-shrink-0 rounded-xl bg-slate-100 overflow-hidden border border-slate-200/60">
                      <Image
                        src={catalogImage("", product.imageUrl)}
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
                        Qty: {quantity} &times; {formatMoney(unitPrice, product.currency ?? "usd")}
                      </p>
                    </div>
                    <div className="text-sm font-bold text-slate-900">
                      {formatMoney(unitPrice * quantity, product.currency ?? "usd")}
                    </div>
                  </li>
                ); })}
              </ul>

              {!clientSecret && !isInitializing && (
                <form aria-label="Checkout coupon" className="flex gap-2" onSubmit={(event) => {
                  event.preventDefault();
                  const code = couponDraft.trim();
                  sessionStorage.setItem("shop-coupon", code);
                  setCouponCode(code);
                }}>
                  <input aria-label="Coupon code" value={couponDraft} onChange={(event) => setCouponDraft(event.target.value)}
                    className="min-w-0 flex-1 rounded border px-2 py-1" placeholder="Coupon code" />
                  <button type="submit" className="text-sm font-semibold">Apply</button>
                  {couponCode && <button type="button" className="text-sm underline" onClick={() => {
                    sessionStorage.removeItem("shop-coupon");
                    setCouponCode("");
                    setCouponDraft("");
                  }}>Remove coupon</button>}
                </form>
              )}
              {/* Calculations Breakdown */}
              <div className="space-y-3 pt-4 border-t border-slate-100 text-sm">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span className="font-semibold text-slate-900">
                    {summaryPrice(estimatedSubtotal)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Standard Shipping</span>
                  <span className="font-semibold text-emerald-600">{india && !quote ? "Enter state and PIN" : quote?.shipping ? summaryPrice(quote.shipping) : "FREE"}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>{quote?.domestic ? (quote.domestic.inclusive ? "GST included" : "GST added") : "Tax"}</span>
                  <span className="font-semibold text-slate-900">{india && !quote ? "Pending quote" : summaryPrice(quote?.tax ?? 0)}</span>
                </div>
                {quote?.domestic && Object.entries(quote.domestic.components).filter(([, amount]) => amount > 0)
                  .map(([label, amount]) => <div key={label} className="flex justify-between text-slate-600"><span>{label.toUpperCase()}</span><span>{summaryPrice(amount)}</span></div>)}
                {Boolean(quote?.discount) && (
                  <div className="flex justify-between text-emerald-700"><span>Discount</span><span>−{summaryPrice(quote!.discount)}</span></div>
                )}
                <div className="pt-3 border-t border-slate-100 flex justify-between text-base font-extrabold text-slate-900">
                  <span>{india && !quote ? "Estimated subtotal" : "Total due"}</span>
                  <span key={total} className="shop-summary-amount text-xl text-indigo-600" aria-live="polite">
                    {summaryPrice(total)}
                  </span>
                </div>
              </div>

              {/* Security Badge */}
              <div className="rounded-xl bg-slate-50 p-4 border border-slate-100 flex items-center gap-3">
                <ShieldCheck className="w-5 h-5 text-emerald-600 flex-shrink-0" />
                <p className="text-xs text-slate-600 leading-relaxed">
                  {india ? "Delivery and GST are calculated for the selected destination." : "Card details are collected by Stripe Elements."}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
