import { requireAdminPage } from "@/lib/auth";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { formatPrice } from "@/lib/utils";
import { CreateProductModal } from "@/components/admin/CreateProductModal";
import {
  DollarSign,
  ShoppingBag,
  Package,
  Truck,
  ArrowRight,
  TrendingUp,
  ShieldAlert,
  Clock,
} from "lucide-react";

export const dynamic = "force-dynamic";

export default async function AdminDashboardPage() {
  await requireAdminPage("/admin");
  const [orders, products, recentAuditLogs] = await Promise.all([
    prisma.order.findMany({
      orderBy: { createdAt: "desc" },
      include: { items: { include: { product: true } } },
    }),
    prisma.product.findMany({
      orderBy: { createdAt: "desc" },
    }),
    prisma.auditLog.findMany({
      take: 5,
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const paidOrders = orders.filter((o) => o.paymentStatus === "PAID");
  const totalRevenue = paidOrders.reduce((sum, o) => sum + o.totalAmount, 0);
  const pendingFulfillmentCount = orders.filter(
    (o) => o.fulfillmentStatus === "UNFULFILLED"
  ).length;

  const lowStockCount = products.filter(
    (p) => p.isActive && p.inventoryCount <= 5
  ).length;

  return (
    <div className="p-6 sm:p-10 space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
            Executive Dashboard
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Store performance metrics, operational health, and administrative audit trails.
          </p>
        </div>
        <CreateProductModal />
      </div>

      {/* Metrics Grid */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {/* Total Settled Revenue */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Settled Revenue
            </span>
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <DollarSign className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-2xl sm:text-3xl font-extrabold text-slate-900">
              {formatPrice(totalRevenue)}
            </span>
            <span className="inline-flex items-center text-xs font-semibold text-emerald-600">
              <TrendingUp className="w-3.5 h-3.5 mr-1" />
              Verified
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            From {paidOrders.length} confirmed transaction(s)
          </p>
        </div>

        {/* Total Orders */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Order Volume
            </span>
            <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <ShoppingBag className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3">
            <span className="text-2xl sm:text-3xl font-extrabold text-slate-900">
              {orders.length}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            {paidOrders.length} paid, {orders.length - paidOrders.length} pending/failed
          </p>
        </div>

        {/* Pending Fulfillment */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Awaiting Dispatch
            </span>
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Truck className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3">
            <span className="text-2xl sm:text-3xl font-extrabold text-slate-900">
              {pendingFulfillmentCount}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Orders needing fulfillment packaging
          </p>
        </div>

        {/* Catalog Health */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Catalog Items
            </span>
            <div className="w-9 h-9 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center">
              <Package className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3">
            <span className="text-2xl sm:text-3xl font-extrabold text-slate-900">
              {products.length}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            {lowStockCount > 0 ? (
              <span className="text-amber-600 font-semibold">{lowStockCount} low/out of stock</span>
            ) : (
              "Stock levels healthy"
            )}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Recent Orders Section (Span 7) */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-base font-bold text-slate-900">Recent Customer Transactions</h2>
              <p className="text-xs text-slate-500">Latest orders placed through checkout</p>
            </div>
            <Link
              href="/admin/orders"
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700 transition-colors"
            >
              <span>View all</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {orders.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              No transactions recorded yet.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {orders.slice(0, 5).map((order) => (
                <li key={order.id} className="py-3 flex items-center justify-between text-sm">
                  <div>
                    <span className="font-semibold text-slate-900">
                      {order.customerEmail}
                    </span>
                    <span className="text-xs text-slate-400 ml-2">
                      ({order.items.length} {order.items.length === 1 ? "item" : "items"})
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-bold text-slate-900">
                      {formatPrice(order.totalAmount)}
                    </span>
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                        order.fulfillmentStatus === "SHIPPED"
                          ? "bg-blue-50 text-blue-700"
                          : order.fulfillmentStatus === "DELIVERED"
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-amber-50 text-amber-700"
                      }`}
                    >
                      {order.fulfillmentStatus}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Audit Log Activity Stream (Span 5) */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-base font-bold text-slate-900">Security & Audit Trail</h2>
              <p className="text-xs text-slate-500">Recent administrative operations</p>
            </div>
            <ShieldAlert className="w-4 h-4 text-slate-400" />
          </div>

          {recentAuditLogs.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              No audit records generated.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {recentAuditLogs.map((log) => (
                <li key={log.id} className="py-3 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-slate-800">
                      {log.action}
                    </span>
                    <span className="text-[10px] text-slate-400 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {new Date(log.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </div>
                  <div className="text-slate-500 text-[11px] truncate">
                    By: {log.userEmail || "System"}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
