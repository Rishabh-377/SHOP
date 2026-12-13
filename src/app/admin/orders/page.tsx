import Link from "next/link";
import { FreshCredentials } from "@/components/admin/FreshCredentials";
import { runReservationCleanup, recoverExpiredReservation } from "@/app/admin/actions";
import { requireAdminPage } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatMoney } from "@/lib/money";
import { fulfillmentOptions } from "@/lib/fulfillment";
import { FulfillmentStatus } from "@/types/enums";
import { OrderFulfillmentButton } from "@/components/admin/OrderFulfillmentButton";
import { ShoppingBag, CreditCard, Clock, User, MapPin } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function AdminOrdersPage({ searchParams }: { searchParams: Promise<{ recovery?: string; q?: string; fulfillment?: string; after?: string }> }) {
  const staff = await requireAdminPage("/admin/orders", "orders.read");
  const paymentDisabled = process.env.SHOP_DISABLE_PAYMENTS === "1";
  const { recovery, q, fulfillment, after } = await searchParams;
  const query = typeof q === "string" ? q.trim().slice(0, 80) : "";
  const states = Object.values(FulfillmentStatus);
  const status = states.find((value) => value === fulfillment);
  const cursor = typeof after === "string" && /^[\w-]{1,128}$/.test(after) ? after : undefined;
  const can = (permission: Parameters<typeof staff.permissions.includes>[0]) => staff.permissions.includes(permission);
  const [holds, exceptions, page] = await Promise.all([
    can("inventory.write") ? prisma.checkoutAttempt.findMany({
      where: { reservationExpiresAt: { lte: new Date() }, status: { in: ["OPEN", "RECONCILE"] } },
      select: { id: true, cleanupError: true, reservations: { select: { status: true, quantity: true }, take: 30 } },
      take: 20, orderBy: { reservationExpiresAt: "asc" },
    }) : [],
    can("reconciliation.read") ? prisma.paymentReconciliation.findMany({ orderBy: { createdAt: "desc" }, take: 10 }) : [],
    prisma.order.findMany({
      where: { ...(status ? { fulfillmentStatus: status } : {}), ...(query ? { orderNumber: { contains: query } } : {}) },
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}), take: 26,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      include: { items: { take: 30, include: { product: { select: { title: true } } } },
        fulfillmentEvents: { take: 5, orderBy: { createdAt: "desc" } } },
    }),
  ]);
  const orders = page.slice(0, 25);

  return (
    <div className="p-6 sm:p-10 space-y-8">
      {can("inventory.write") && <section className="rounded-xl border bg-white p-4 space-y-3">
        <h2 className="font-bold">Expired stock reservations</h2>
        {paymentDisabled ? <p>Stripe reservation recovery is unavailable in this environment.</p> : <form action={runReservationCleanup}><button type="submit" className="underline">Check up to three expired checkouts</button></form>}
        {recovery && <p role="status">{recovery === "offline" ? "Payment recovery is unavailable." : recovery === "verified" ? "Stripe reference verified." : "Unable to verify the reference."}</p>}
        <ul className="space-y-3">
          {holds.map((hold) => (
            <li key={hold.id} className="break-all text-sm">
              <p>{hold.id} · {hold.reservations.map((item) => `${item.quantity} ${item.status}`).join(", ")}</p>
              {hold.cleanupError && <p>{hold.cleanupError}</p>}
              {!paymentDisabled && can("reconciliation.write") && hold.cleanupError === "ATTACH_VERIFIED_INTENT" && (
                <form action={recoverExpiredReservation} className="flex flex-wrap gap-2"><FreshCredentials />
                  <input type="hidden" name="attemptId" value={hold.id} />
                  <input className="border rounded px-2" name="intentId" aria-label="Stripe PaymentIntent" required />
                  <button className="underline" type="submit">Verify Stripe reference</button>
                </form>
              )}
            </li>
          ))}
        </ul>
      </section>}
      {exceptions.length > 0 && (
        <section className="rounded-xl border border-amber-200 bg-amber-50 p-4">
          <h2 className="font-bold">Payment exceptions</h2>
          <Link className="underline" href="/admin/reconciliation">Open case queue</Link>
          <ul className="mt-2 space-y-2 text-sm">
            {exceptions.map((entry) => (
              <li key={entry.paymentIntentId} className="break-all">
                {entry.paymentIntentId} · {entry.reason} · {entry.receivedAmount} {entry.currency.toUpperCase()} minor units
                {entry.expectedAmount !== null && ` · expected ${entry.expectedAmount}`}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Page Title Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
            Order Operations & Fulfillment
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Monitor incoming customer purchases, inspect line items, and manage lifecycle fulfillment.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-slate-200 px-3 py-1 text-xs font-bold text-slate-700">
            {orders.length} on this page
          </span>
        </div>
      </div>

      <form className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">Order reference<input name="q" defaultValue={query} maxLength={80} className="rounded-lg border p-2" /></label>
        <label className="grid gap-1 text-sm">Fulfillment<select name="fulfillment" defaultValue={status ?? ""} className="rounded-lg border p-2">
          <option value="">All orders</option>{states.map((value) => <option key={value} value={value}>{value.toLowerCase()}</option>)}
        </select></label>
        <button className="rounded-lg bg-slate-900 px-4 py-2 text-white">Filter orders</button>
      </form>
      <div className="rounded-2xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
        {orders.length === 0 ? (
          <div className="p-12 text-center">
            <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center mx-auto text-slate-400 mb-3">
              <ShoppingBag className="w-6 h-6" />
            </div>
            <h3 className="text-base font-semibold text-slate-900">No customer orders yet</h3>
            <p className="text-xs text-slate-500 mt-1">
              Customer orders processed via Stripe checkout will appear here in real-time.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-600">
              <thead className="bg-slate-50 text-xs uppercase font-semibold text-slate-500 border-b border-slate-200/80">
                <tr>
                  <th scope="col" className="px-6 py-4">Order ID & Date</th>
                  <th scope="col" className="px-6 py-4">Customer Details</th>
                  <th scope="col" className="px-6 py-4">Purchased Items</th>
                  <th scope="col" className="px-6 py-4">Total Amount</th>
                  <th scope="col" className="px-6 py-4">Payment</th>
                  <th scope="col" className="px-6 py-4 text-right">Fulfillment Lifecycle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((order) => {
                  const isPaid = order.paymentStatus === "PAID";

                  return (
                    <tr key={order.id} className="hover:bg-slate-50/60 transition-colors">
                      {/* Order ID & Date */}
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="font-mono text-xs font-bold text-slate-900">
                          #{order.orderNumber ?? order.id.slice(-8).toUpperCase()}
                        </div>
                        <div className="flex items-center gap-1 text-[11px] text-slate-400 mt-1">
                          <Clock className="w-3 h-3" />
                          <span>
                            {new Date(order.createdAt).toLocaleDateString("en-US", {
                              month: "short",
                              day: "numeric",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                      </td>

                      {/* Customer Info & Shipping */}
                      <td className="px-6 py-4">
                        <div className="font-medium text-slate-900">
                          {order.customerName || "Customer"}
                        </div>
                        <div className="text-xs text-slate-500">{order.customerEmail}</div>
                        {order.shippingCity && (
                          <div className="flex items-center gap-1 text-[11px] text-slate-400 mt-0.5">
                            <MapPin className="w-3 h-3 text-slate-400" />
                            <span>
                              {order.shippingCity}
                              {order.shippingState ? `, ${order.shippingState}` : ""}
                            </span>
                          </div>
                        )}
                      </td>

                      {/* Purchased Items */}
                      <td className="px-6 py-4">
                        <div className="space-y-1">
                          {order.items.map((item) => (
                            <div key={item.id} className="text-xs text-slate-700">
                              <span className="font-semibold text-slate-900">
                                {item.quantity}&times;
                              </span>{" "}
                              {item.product?.title || "Item"}
                              <span className="text-slate-400 ml-1">
                                ({formatMoney(item.priceAtPurchase, order.currency)})
                              </span>
                            </div>
                          ))}
                        </div>
                      </td>

                      {/* Total Amount */}
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span className="font-bold text-slate-900">
                          {formatMoney(order.totalAmount, order.currency)}
                        </span>
                      </td>

                      {/* Payment Status */}
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold ${
                            isPaid
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : "bg-amber-50 text-amber-700 border border-amber-200"
                          }`}
                        >
                          <CreditCard className="w-3 h-3" />
                          <span>{order.paymentStatus}</span>
                        </span>
                        {can("refunds.read") && <Link className="mt-2 block underline" href={`/admin/refunds?order=${encodeURIComponent(order.id)}`}>Refunds</Link>}
                      </td>

                      {/* Fulfillment Status & Action */}
                      <td className="px-6 py-4 whitespace-nowrap text-right">
                        <OrderFulfillmentButton
                          orderId={order.id}
                          currentStatus={order.fulfillmentStatus}
                          options={can("fulfillment.write") ? fulfillmentOptions(order) : []}
                        />
                        {order.trackingNumber && <p className="text-left text-xs">{order.trackingCarrier} · {order.trackingNumber}</p>}
                        {can("fulfillment.write") && !!order.fulfillmentEvents.length && <details className="text-left"><summary>Staff history</summary>
                          <ul>{order.fulfillmentEvents.map(event => <li className="whitespace-normal" key={event.id}>
                            {event.status} · {event.createdAt.toLocaleDateString("en-US")}
                            {event.privateNote && ` · ${event.privateNote}`}</li>)}</ul>
                        </details>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {page[25] && <Link className="underline" href={`/admin/orders?${new URLSearchParams({
        after: orders[24].id, ...(query ? { q: query } : {}), ...(status ? { fulfillment: status } : {}),
      })}`}>Next page</Link>}
    </div>
  );
}
