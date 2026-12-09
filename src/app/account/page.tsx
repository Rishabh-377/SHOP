import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentCustomer } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatPrice } from "@/lib/utils";
import { logoutCustomer } from "@/app/actions/customer";
import {
  User,
  ShoppingBag,
  MapPin,
  Heart,
  LogOut,
  ArrowRight,
  Clock,
  PackageCheck,
} from "lucide-react";

export const dynamic = "force-dynamic";

export default async function CustomerAccountPage() {
  const customer = await getCurrentCustomer();
  if (!customer) {
    redirect("/login?from=/account");
  }

  const [userProfile, orders, addresses, wishlistCount] = await Promise.all([
    prisma.user.findUnique({
      where: { id: customer.userId },
    }),
    prisma.order.findMany({
      where: {
        userId: customer.userId,
      },
      orderBy: { createdAt: "desc" },
      include: {
        items: {
          include: { product: true },
        },
      },
    }),
    prisma.address.findMany({
      where: { userId: customer.userId },
    }),
    prisma.wishlistItem.count({
      where: { userId: customer.userId, product: { isActive: true } },
    }),
  ]);

  const defaultAddress = addresses.find((a) => a.isDefault) || addresses[0];

  return (
    <div className="min-h-screen bg-slate-50 py-10 sm:py-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        {/* Account Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-slate-200">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-indigo-600">
              Customer Account
            </span>
            <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 mt-1">
              Welcome, {userProfile?.name || customer.email}
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Member since {new Date(userProfile?.createdAt || Date.now()).toLocaleDateString("en-US", { month: "long", year: "numeric" })}
            </p>
          </div>

          <form action={logoutCustomer}>
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </form>
        </div>

        <Link href="/account/security" className="underline">Profile and security</Link>
        {/* Overview Stat Cards */}
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          <Link
            href="/account/orders"
            className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm hover:shadow-md transition-all group"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Total Orders
              </span>
              <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center group-hover:bg-indigo-600 group-hover:text-white transition-colors">
                <ShoppingBag className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-3 text-3xl font-extrabold text-slate-900">
              {orders.length}
            </div>
            <span className="text-xs text-indigo-600 font-medium mt-2 inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
              View order history &rarr;
            </span>
          </Link>

          <Link
            href="/account/addresses"
            className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm hover:shadow-md transition-all group"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Saved Addresses
              </span>
              <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center group-hover:bg-emerald-600 group-hover:text-white transition-colors">
                <MapPin className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-3 text-3xl font-extrabold text-slate-900">
              {addresses.length}
            </div>
            <span className="text-xs text-emerald-600 font-medium mt-2 inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
              Manage addresses &rarr;
            </span>
          </Link>

          <Link
            href="/wishlist"
            className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm hover:shadow-md transition-all group"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Wishlist Items
              </span>
              <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center group-hover:bg-rose-600 group-hover:text-white transition-colors">
                <Heart className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-3 text-3xl font-extrabold text-slate-900">
              {wishlistCount}
            </div>
            <span className="text-xs text-rose-600 font-medium mt-2 inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
              View wishlist &rarr;
            </span>
          </Link>
        </div>

        {/* Recent Orders Section */}
        <div className="rounded-3xl border border-slate-200/80 bg-white p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Recent Purchases</h2>
              <p className="text-xs text-slate-500 mt-0.5">Track shipment progress and inspect receipt breakdowns.</p>
            </div>
            <Link
              href="/account/orders"
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 flex items-center gap-1"
            >
              <span>See all</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {orders.length === 0 ? (
            <div className="py-12 text-center text-slate-400 space-y-3">
              <ShoppingBag className="w-10 h-10 mx-auto text-slate-300" />
              <p className="text-sm">You haven&apos;t placed any orders yet.</p>
              <Link
                href="/"
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-slate-800 transition-colors"
              >
                Start Shopping
              </Link>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {orders.slice(0, 3).map((order) => (
                <div key={order.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-sm text-slate-900">
                        #{order.orderNumber || order.id.slice(-8).toUpperCase()}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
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
                    <p className="text-xs text-slate-500">
                      {order.items.length} {order.items.length === 1 ? "item" : "items"} • Ordered on{" "}
                      {new Date(order.createdAt).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </p>
                  </div>

                  <div className="flex items-center gap-4">
                    <span className="font-bold text-base text-slate-900">
                      {formatPrice(order.totalAmount)}
                    </span>
                    <Link
                      href={`/orders/${order.id}`}
                      className="rounded-xl bg-slate-100 hover:bg-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors"
                    >
                      Track Order
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
