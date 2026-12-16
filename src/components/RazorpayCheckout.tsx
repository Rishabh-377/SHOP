"use client";

import { useRef, useState, type FormEvent } from "react";

type Completion = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type CheckoutConstructor = new (options: {
  key: string; order_id: string; amount: number; currency: "INR"; name: string;
  handler: (payload: Completion) => void; modal: { ondismiss: () => void }; retry: { enabled: boolean };
}) => { open(): void; on(event: "payment.failed", callback: () => void): void };

let loading: Promise<CheckoutConstructor> | undefined;
function loadCheckout() {
  const browser = window as Window & { Razorpay?: CheckoutConstructor };
  if (browser.Razorpay) return Promise.resolve(browser.Razorpay);
  loading ??= new Promise<CheckoutConstructor>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    const failed = () => {
      script.remove();
      reject(new Error("Razorpay Checkout could not load. Check your payment status before trying again."));
    };
    const timer = window.setTimeout(failed, 10_000);
    script.onload = () => {
      window.clearTimeout(timer);
      if (browser.Razorpay) resolve(browser.Razorpay);
      else failed();
    };
    script.onerror = () => { window.clearTimeout(timer); failed(); };
    document.head.appendChild(script);
  }).catch(error => { loading = undefined; throw error; });
  return loading;
}

export function RazorpayCheckout({ cart, couponCode, quoteHash, destination, onRequote }: {
  cart: string; couponCode: string; quoteHash: string; destination: { country: "IN"; state: string; postalCode: string };
  onRequote: (value: unknown) => void;
}) {
  const lock = useRef(false);
  const [processing, setProcessing] = useState(false);
  const [message, setMessage] = useState("");
  const [statusUrl, setStatusUrl] = useState("");
  const [pending, setPending] = useState(false);

  async function pay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current || pending) return;
    lock.current = true;
    setProcessing(true);
    setMessage("");
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const { email, ...address } = fields;
    try {
      const saved = JSON.parse(sessionStorage.getItem("shop-razorpay-attempt") ?? "null");
      const attemptId = saved?.quoteHash === quoteHash ? saved.attemptId : crypto.randomUUID();
      sessionStorage.setItem("shop-razorpay-attempt", JSON.stringify({ attemptId, quoteHash }));
      const response = await fetch("/api/checkout/razorpay", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: JSON.parse(cart), couponCode: couponCode || undefined, quoteHash,
          attemptId, email, address: { ...address, ...destination } }),
      });
      const result = await response.json();
      if (response.status === 409 && result.quote) {
        onRequote(result.quote);
        throw new Error("The price changed. Review the new total before paying.");
      }
      if (!response.ok || !/^rz_[a-f0-9]{64}$/.test(result.reference)) {
        throw new Error(result.error || "Unable to start the Razorpay test checkout.");
      }
      const url = `/checkout/success?payment_reference=${result.reference}`;
      setStatusUrl(url);
      sessionStorage.setItem("shop-checkout-payment", JSON.stringify({ reference: result.reference, cart }));
      if (result.pending) {
        setPending(true);
        setMessage("Checkout is pending verification. Check its status before paying again.");
        return;
      }
      const Checkout = await loadCheckout();
      let finished!: () => void;
      const closed = new Promise<void>(resolve => { finished = resolve; });
      let submitted = false;
      const widget = new Checkout({
        order_id: result.providerOrderId, key: result.keyId, amount: result.total, currency: "INR", name: "SHOP · Test payment",
        retry: { enabled: true },
        handler: details => {
          if (submitted) return;
          submitted = true;
          setPending(true);
          void fetch(`/orders/${result.reference}/razorpay-confirm`, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(details),
            signal: AbortSignal.timeout(12_000),
          }).finally(() => { window.location.assign(url); }).catch(() => undefined);
          finished();
        },
        modal: { ondismiss: () => {
          if (!submitted) setMessage("Checkout closed. Check the payment status or reopen the same checkout.");
          finished();
        } },
      });
      widget.on("payment.failed", () => setMessage("The payment attempt failed. You can retry within the Razorpay window."));
      widget.open();
      await closed;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Checkout is unavailable.");
    } finally {
      lock.current = false;
      setProcessing(false);
    }
  }

  return <form className="space-y-4 border-t pt-4" aria-label="Razorpay test checkout" onSubmit={pay}>
    <p className="text-sm font-medium">Razorpay test mode · Use synthetic customer details.</p>
    <fieldset disabled={processing || pending} className="grid gap-3 sm:grid-cols-2">
      {[
        ["name", "Recipient name", "name", 100], ["email", "Email address", "email", 254],
        ["phone", "Indian mobile number", "tel", 32], ["city", "City", "address-level2", 80],
        ["street", "Street address", "address-line1", 200], ["locality", "Locality", "address-line2", 100],
      ].map(([name, label, autocomplete, max]) => <label className="grid gap-1" key={name}>{label}
        <input className="rounded border p-2" name={String(name)} autoComplete={String(autocomplete)}
          type={name === "email" ? "email" : name === "phone" ? "tel" : "text"} maxLength={Number(max)} required />
      </label>)}
      <button className="rounded bg-slate-900 px-4 py-2 font-semibold text-white disabled:opacity-50">
        {processing ? "Razorpay checkout open…" : "Continue to Razorpay"}
      </button>
    </fieldset>
    {message && <p role="status" className="text-sm">{message}</p>}
    {statusUrl && <a href={statusUrl} className="text-sm underline">Check Razorpay payment status</a>}
  </form>;
}
