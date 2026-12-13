import { catalogImage } from "@/lib/catalog-images";
import Link from "next/link";
import { notFound } from "next/navigation";
import Image from "next/image";
import { OrderReturns } from "@/components/OrderReturns";
import { GuestRecoveryButton } from "@/components/GuestRecoveryButton";
import { findAccessibleOrder, hasGuestAccess } from "@/lib/order-access";
import { formatMoney } from "@/lib/money";
import {
  CheckCircle2,
  Clock,
  Truck,
  Package,
  CreditCard,
  ArrowLeft,
  ShoppingBag,
  RotateCcw,
} from "lucide-react";

export const dynamic = "force-dynamic";

interface OrderTrackingPageProps {
  params: Promise<{ id: string }>;
}

export default async function OrderTrackingPage({ params }: OrderTrackingPageProps) {
  const { id } = await params;

  const order = await findAccessibleOrder(id);

  if (!order) {
    notFound();
  }

  const synthetic = order.orderNumber?.startsWith("DEMO-");
  const guestAccess = await hasGuestAccess(id);

  // Order Lifecycle Timeline calculations
  const steps = [
    { title: "Order Placed", date: order.createdAt, status: "complete" },
    {
      title: synthetic ? "Synthetic order confirmed" : "Payment Confirmed",
      date: order.createdAt,
      status: order.paymentStatus === "PAID" ? "complete" : "current",
    },
    {
      title: "Processing & Packaging",
      date: null,
      status:
        ["PROCESSING", "READY_TO_SHIP"].includes(order.fulfillmentStatus)
          ? "current"
          : order.fulfillmentStatus === "SHIPPED" || order.fulfillmentStatus === "DELIVERED"
          ? "complete"
          : "upcoming",
    },
    {
      title: "Dispatched & In Transit",
      date: null,
      status:
        order.fulfillmentStatus === "SHIPPED"
          ? "current"
          : order.fulfillmentStatus === "DELIVERED"
          ? "complete"
          : "upcoming",
    },
    {
      title: "Delivered",
      date: null,
      status: order.fulfillmentStatus === "DELIVERED" ? "complete" : "upcoming",
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50 py-10 sm:py-16">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Navigation & Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <Link
              href="/account/orders"
              className="inline-flex items-center text-xs font-semibold text-slate-500 hover:text-slate-900 transition-colors mb-2"
            >
              <ArrowLeft className="w-3.5 h-3.5 mr-1" />
              <span>Back to Orders</span>
            </Link>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
              Order #{order.orderNumber || order.id.slice(-8).toUpperCase()}
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              Placed on {new Date(order.createdAt).toLocaleDateString(order.currency === "inr" ? "en-IN" : "en-US", {
                timeZone: order.currency === "inr" ? "Asia/Kolkata" : undefined,
                month: "long", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit",
              })}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`px-3 py-1 rounded-full text-xs font-bold ${
                order.fulfillmentStatus === "DELIVERED"
                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                  : order.fulfillmentStatus === "SHIPPED"
                  ? "bg-blue-50 text-blue-700 border border-blue-200"
                  : "bg-amber-50 text-amber-700 border border-amber-200"
              }`}
            >
              {order.fulfillmentStatus}
            </span>
          </div>
        </div>

        {/* Visual Progress Timeline */}
        <div className="rounded-3xl border border-slate-200/80 bg-white p-6 sm:p-8 shadow-sm space-y-6">
          <h2 className="text-base font-bold text-slate-900">Shipment Progress</h2>

          <div className="relative flex flex-col md:flex-row justify-between gap-4">
            {steps.map((step, idx) => {
              const isComplete = step.status === "complete";
              const isCurrent = step.status === "current";

              return (
                <div key={step.title} className="flex-1 flex flex-row md:flex-col items-center md:items-center text-center gap-3">
                  <div
                    className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs shadow-sm ${
                      isComplete
                        ? "bg-emerald-600 text-white"
                        : isCurrent
                        ? "bg-indigo-600 text-white animate-pulse"
                        : "bg-slate-100 text-slate-400 border border-slate-200"
                    }`}
                  >
                    {isComplete ? <CheckCircle2 className="w-5 h-5" /> : idx + 1}
                  </div>
                  <div className="text-left md:text-center">
                    <p className={`text-xs font-bold ${isComplete || isCurrent ? "text-slate-900" : "text-slate-400"}`}>
                      {step.title}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {order.trackingNumber && (
            <div className="mt-4 rounded-xl bg-slate-50 border border-slate-200/60 p-4 text-xs flex items-center justify-between">
              <div>
                <span className="font-semibold text-slate-700">Carrier:</span> {order.trackingCarrier || "Carrier not recorded"}
                <span className="ml-4 font-semibold text-slate-700">Tracking #:</span> <span className="font-mono text-slate-900">{order.trackingNumber}</span>
              </div>
            </div>
          )}
        </div>

        {/* Order Details & Summary Grid */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
          {/* Purchased Line Items (Span 7) */}
          <div className="md:col-span-7 rounded-3xl border border-slate-200/80 bg-white p-6 sm:p-8 shadow-sm space-y-6">
            <h2 className="text-base font-bold text-slate-900">Purchased Items</h2>

            <ul className="divide-y divide-slate-100">
              {order.items.map(({ id: itemId, product, quantity, priceAtPurchase }) => (
                <li key={itemId} className="py-4 flex items-center gap-4">
                  <div className="relative h-16 w-16 rounded-xl bg-slate-100 overflow-hidden border border-slate-200/60 flex-shrink-0">
                    <Image
                      src={catalogImage("", product?.imageUrl ?? "")}
                      alt={product?.title || "Item"}
                      fill
                      sizes="64px"
                      className="object-cover object-center"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h4 className="text-sm font-semibold text-slate-900 truncate">
                      {product?.title || "Item"}
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Quantity: {quantity} &times; {formatMoney(priceAtPurchase, order.currency)}
                    </p>
                  </div>
                  <div className="text-sm font-bold text-slate-900">
                    {formatMoney(priceAtPurchase * quantity, order.currency)}
                  </div>
                </li>
              ))}
            </ul>
          </div>

          {/* Payment Receipt (Span 5) */}
          <div className="md:col-span-5 space-y-6">
            {guestAccess && <GuestRecoveryButton reference={id} />}
            <div className="rounded-3xl border border-slate-200/80 bg-white p-6 sm:p-8 shadow-sm space-y-6">
              <h2 className="text-base font-bold text-slate-900">Payment Breakdown</h2>

              <div className="space-y-2.5 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span className="font-semibold text-slate-900">{formatMoney(order.subtotalAmount || order.totalAmount, order.currency)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Standard Shipping</span>
                  <span className="font-semibold">{formatMoney(order.shippingAmount, order.currency)}</span>
                </div>
                {order.taxAmount > 0 && <div className="flex justify-between"><span>GST included in total</span><span>{formatMoney(order.taxAmount, order.currency)}</span></div>}
                {order.discountAmount > 0 && <div className="flex justify-between"><span>Discount</span><span>−{formatMoney(order.discountAmount, order.currency)}</span></div>}
                <div className="pt-3 border-t border-slate-100 flex justify-between text-sm font-extrabold text-slate-900">
                  <span>{synthetic ? "Synthetic order total" : order.paymentStatus === "PAID" ? "Total paid" : "Order total"}</span>
                  <span className="text-base text-indigo-600">{formatMoney(order.totalAmount, order.currency)}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
        {!!order.fulfillmentEvents.length && <section className="rounded-2xl border bg-white p-5">
          <h2 className="text-lg font-semibold">Recorded shipment history</h2>
          <ul>{order.fulfillmentEvents.map(event => <li key={event.id}>
            {event.status.toLowerCase().replaceAll("_", " ")} · {event.createdAt.toLocaleDateString(order.currency === "inr" ? "en-IN" : "en-US", {
              timeZone: order.currency === "inr" ? "Asia/Kolkata" : undefined,
            })}
            {event.tracking && ` · ${event.carrier ?? "Carrier not recorded"} · ${event.tracking}`}
          </li>)}</ul>
        </section>}
        {!!order.refunds.length && <section className="rounded-2xl border bg-white p-5">
          <h2 className="text-lg font-semibold">Refund status</h2>
          <ul>{order.refunds.map(refund => <li key={refund.id}>
            {refund.source === "DEMO" && "Synthetic · "}{refund.amount} {refund.currency.toUpperCase()} minor units · {refund.status === "SUCCEEDED" ? "confirmed" : "pending confirmation"}
          </li>)}</ul>
        </section>}
        {!!order.financialDocuments?.length && <section className="rounded-2xl border bg-white p-5">
          <h2 className="text-lg font-semibold">Financial documents</h2>
          <ul>{order.financialDocuments.map(record => <li key={record.id}>
            <Link className="underline" href={`/orders/${id}/documents/${record.id}`}>{record.kind.replaceAll("_", " ").toLowerCase()} {record.number}</Link>
          </li>)}</ul>
        </section>}
        <OrderReturns reference={id} order={order} />
      </div>
    </div>
  );
}
