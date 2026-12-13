import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentCustomer } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatMoney } from "@/lib/money";
import { ArrowLeft, ShoppingBag, ArrowRight } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function CustomerOrdersPage() {
  const customer = await getCurrentCustomer();
  if (!customer) {
    redirect("/login?from=/account/orders");
  }

  const orders = await prisma.order.findMany({
    where: {
      userId: customer.userId,
    },
    orderBy: { createdAt: "desc" },
    include: {
      items: {
        include: { product: true },
      },
    },
  });

  return (
    <div className="min-h-screen bg-slate-50 py-10 sm:py-16">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div>
          <Link
            href="/account"
            className="inline-flex items-center text-xs font-semibold text-slate-500 hover:text-slate-900 transition-colors mb-3"
          >
            <ArrowLeft className="w-3.5 h-3.5 mr-1" />
            <span>Back to Account</span>
          </Link>
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">
            Order History
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            View all past purchases, tracking details, and invoices.
          </p>
        </div>

        {orders.length === 0 ? (
          <div className="rounded-3xl border border-slate-200/80 bg-white p-12 text-center space-y-4">
            <ShoppingBag className="w-12 h-12 mx-auto text-slate-300" />
            <h3 className="text-base font-bold text-slate-900">No orders found</h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              You have not placed any orders yet. Discover our curated collection to get started.
            </p>
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-6 py-3 text-xs font-semibold text-white shadow-md hover:bg-slate-800 transition-colors"
            >
              Browse Catalog
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {orders.map((order) => (
              <article
                key={order.id}
                className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm hover:shadow-md transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-6"
              >
                <div className="space-y-2">
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono font-bold text-base text-slate-900">
                      #{order.orderNumber || order.id.slice(-8).toUpperCase()}
                    </span>
                    <span
                      className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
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

                  <div className="text-xs text-slate-500 space-y-1">
                    <p>
                      Placed on{" "}
                      {new Date(order.createdAt).toLocaleDateString(order.currency === "inr" ? "en-IN" : "en-US", {
                        timeZone: order.currency === "inr" ? "Asia/Kolkata" : undefined,
                        month: "long",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </p>
                    <p className="text-slate-700 font-medium">
                      {order.items.map((i) => `${i.quantity}x ${i.product?.title || "Item"}`).join(", ")}
                    </p>
                  </div>
                </div>

                <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-3 pt-3 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                  <div className="text-xl font-extrabold text-slate-900">
                    {formatMoney(order.totalAmount, order.currency)}
                  </div>
                  <Link
                    href={`/orders/${order.id}`}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-slate-800 transition-colors"
                  >
                    <span>View Tracking & Receipt</span>
                    <ArrowRight className="w-3 h-3" />
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
