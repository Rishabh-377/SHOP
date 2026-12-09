"use client";

import { useEffect, useRef, useState } from "react";
import {
  PaymentElement,
  useStripe,
  useElements,
} from "@stripe/react-stripe-js";
import { Lock, Loader2 } from "lucide-react";
import { getSavedShippingAddresses } from "@/app/actions/customer";
import { formatPrice } from "@/lib/utils";

interface CheckoutPaymentFormProps {
  totalAmountInCents: number;
}

export function CheckoutPaymentForm({
  totalAmountInCents,
}: CheckoutPaymentFormProps) {
  const stripe = useStripe();
  const elements = useElements();

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Shipping Form State
  const submission = useRef(false);
  const [saved, setSaved] = useState<Awaited<ReturnType<typeof getSavedShippingAddresses>>>([]);
  useEffect(() => {
    let current = true;
    getSavedShippingAddresses().then((addresses) => { if (current) setSaved(addresses); }).catch(() => {});
    return () => { current = false; };
  }, []);
  const [shippingData, setShippingData] = useState({
    name: "",
    email: "",
    address: "",
    city: "",
    state: "",
    postalCode: "",
  });

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setShippingData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!stripe || !elements || submission.current) {
      // Stripe.js has not loaded yet
      return;
    }

    submission.current = true;
    setIsLoading(true);
    setErrorMessage(null);

    // Trigger form validation and payment confirmation with Stripe Elements
    const { error } = await stripe.confirmPayment({
      elements,
      confirmParams: {
        return_url: `${window.location.origin}/checkout/success`,
        receipt_email: shippingData.email || undefined,
        shipping: {
          name: shippingData.name,
          address: {
            line1: shippingData.address,
            city: shippingData.city,
            state: shippingData.state,
            postal_code: shippingData.postalCode,
            country: "US",
          },
        },
      },
    }).catch(() => ({ error: { type: "request_failure", message: "" } }));

    // This code will only execute if an immediate error occurs (e.g. card declined)
    if (error) {
      if (error.type === "card_error" || error.type === "validation_error") {
        setErrorMessage(error.message || "An error occurred with your payment card.");
      } else {
        setErrorMessage("An unexpected payment error occurred. Please try again.");
      }
      submission.current = false;
      setIsLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-8">
      {/* 1. Shipping Information Section */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 sm:p-8 shadow-sm">
        <h2 className="text-lg font-bold text-slate-900 mb-5">
          1. Shipping Information
        </h2>

        {saved.length > 0 && <label className="mb-4 grid gap-1 text-sm">Saved shipping address
          <select defaultValue="" className="rounded-lg border p-2" onChange={(event) => {
            const address = saved.find((item) => item.id === event.target.value);
            if (address) setShippingData((previous) => ({ ...previous, name: address.name,
              address: address.street, city: address.city, state: address.state, postalCode: address.postalCode }));
            else setShippingData((previous) => ({ ...previous, name: "", address: "", city: "", state: "", postalCode: "" }));
          }}>
            <option value="">Enter an address</option>
            {saved.map((address) => <option key={address.id} value={address.id}>{address.street}, {address.city}</option>)}
          </select>
        </label>}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {/* Full Name */}
          <div className="sm:col-span-2">
            <label
              htmlFor="name"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5"
            >
              Full Name *
            </label>
            <input
              type="text"
              id="name"
              name="name"
              required
              value={shippingData.name}
              onChange={handleInputChange}
              placeholder="Jane Doe"
              className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus:ring-1 focus:ring-indigo-600"
            />
          </div>

          {/* Email Address */}
          <div className="sm:col-span-2">
            <label
              htmlFor="email"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5"
            >
              Email Address *
            </label>
            <input
              type="email"
              id="email"
              name="email"
              required
              value={shippingData.email}
              onChange={handleInputChange}
              placeholder="jane.doe@example.com"
              className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus:ring-1 focus:ring-indigo-600"
            />
          </div>

          {/* Street Address */}
          <div className="sm:col-span-2">
            <label
              htmlFor="address"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5"
            >
              Street Address *
            </label>
            <input
              type="text"
              id="address"
              name="address"
              required
              value={shippingData.address}
              onChange={handleInputChange}
              placeholder="123 Market Street, Apt 4B"
              className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus:ring-1 focus:ring-indigo-600"
            />
          </div>

          {/* City */}
          <div>
            <label
              htmlFor="city"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5"
            >
              City *
            </label>
            <input
              type="text"
              id="city"
              name="city"
              required
              value={shippingData.city}
              onChange={handleInputChange}
              placeholder="San Francisco"
              className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus:ring-1 focus:ring-indigo-600"
            />
          </div>

          {/* State / Province */}
          <div>
            <label
              htmlFor="state"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5"
            >
              State / Province *
            </label>
            <input
              type="text"
              id="state"
              name="state"
              required
              value={shippingData.state}
              onChange={handleInputChange}
              placeholder="CA"
              className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus:ring-1 focus:ring-indigo-600"
            />
          </div>

          {/* ZIP / Postal Code */}
          <div className="sm:col-span-2">
            <label
              htmlFor="postalCode"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5"
            >
              ZIP / Postal Code *
            </label>
            <input
              type="text"
              id="postalCode"
              name="postalCode"
              required
              value={shippingData.postalCode}
              onChange={handleInputChange}
              placeholder="94103"
              className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus:ring-1 focus:ring-indigo-600"
            />
          </div>
        </div>
      </div>

      {/* 2. Payment Section (Stripe Elements) */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 sm:p-8 shadow-sm">
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-lg font-bold text-slate-900">
            2. Payment Method
          </h2>
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <Lock className="w-3.5 h-3.5 text-emerald-600" />
            <span>256-bit Encrypted</span>
          </div>
        </div>

        {/* Stripe Payment Element (PCI Isolated) */}
        <div className="min-h-[220px]">
          <PaymentElement
            id="payment-element"
            options={{
              layout: "tabs",
            }}
          />
        </div>

        {/* Error Banner */}
        {errorMessage && (
          <div className="mt-4 rounded-xl bg-red-50 p-4 border border-red-200 text-sm text-red-700 flex items-start space-x-2">
            <span>⚠️</span>
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Submit & Pay Button */}
        <button
          type="submit"
          disabled={isLoading || !stripe || !elements}
          className="mt-6 w-full flex items-center justify-center gap-2 rounded-xl bg-slate-900 py-4 px-6 text-center text-base font-semibold text-white shadow-md hover:bg-slate-800 active:scale-[0.99] disabled:bg-slate-300 disabled:cursor-not-allowed transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:ring-offset-2"
        >
          {isLoading ? (
            <>
              <Loader2 className="w-5 h-5 animate-spin" />
              <span>Processing Payment...</span>
            </>
          ) : (
            <>
              <Lock className="w-4 h-4" />
              <span>Pay {formatPrice(totalAmountInCents)}</span>
            </>
          )}
        </button>

        <p className="mt-3 text-center text-xs text-slate-400">
          Payment processed securely via Stripe. Your card information never touches our servers.
        </p>
      </div>
    </form>
  );
}
