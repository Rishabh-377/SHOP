import { getMerchantSettings } from "@/lib/merchant-settings";
import { lowStockWhere } from "@/lib/inventory-queries";
import Link from "next/link";
import { ArrowUpRight, Boxes, CircleDollarSign, PackageCheck, ShoppingBag, Users } from "lucide-react";
import { requireAdminPage } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { storeBrand } from "@/lib/store-brand";
import { financialSummary } from "@/lib/financial-summary";
import { formatMoney } from "@/lib/money";
import { CreateProductModal } from "@/components/admin/CreateProductModal";

export const dynamic = "force-dynamic";

export default async function AdminDashboardPage() {
  const staff = await requireAdminPage("/admin", "overview");
  const { lowStockDefault } = await getMerchantSettings();
  const can = (permission: Parameters<typeof staff.permissions.includes>[0]) => staff.permissions.includes(permission);
  const [paid, orders, products, customers, pending, low, empty, recent, activity] = await Promise.all([
    can("finance.read") ? financialSummary() : null,
    can("orders.read") ? prisma.order.count() : null, can("products.read") ? prisma.product.count() : null,
    can("customers.read") ? prisma.user.count({ where: { role: "CUSTOMER" } }) : null,
    can("orders.read") ? prisma.order.count({ where: { paymentStatus: "PAID", fulfillmentStatus: { in: ["UNFULFILLED", "PROCESSING", "READY_TO_SHIP"] } } }) : null,
    can("inventory.read") ? prisma.product.count({ where: lowStockWhere(lowStockDefault) }) : null,
    can("inventory.read") ? prisma.product.count({ where: { isActive: true, inventoryCount: 0 } }) : null,
    can("orders.read") ? prisma.order.findMany({ take: 6, orderBy: { createdAt: "desc" },
      select: { orderNumber: true, currency: true, totalAmount: true, paymentStatus: true, fulfillmentStatus: true } }) : [],
    can("audit.read") ? prisma.auditLog.findMany({ take: 5, orderBy: { createdAt: "desc" }, select: { id: true, action: true, createdAt: true } }) : [],
  ]);
  const india = can("products.write") && await prisma.indianCommerceSettings.findUnique({ where: { id: "store" }, select: { id: true } });
  const capturedDisplay = paid?.totals.map(({ currency, gross }) => {
    const whole = (gross / 100n).toLocaleString(currency === "inr" ? "en-IN" : "en-US");
    return `${currency.toUpperCase()} ${whole}.${String(gross % 100n).padStart(2, "0")}`;
  }).join(" · ");
  const metrics = [
    [storeBrand.demo ? "Sample paid order value" : "Verified captured sales", paid ? capturedDisplay || "No captures" : null, CircleDollarSign],
    ["Orders", orders, ShoppingBag], ["Products", products, Boxes], ["Customers", customers, Users],
  ] as const;

  return <main className="mx-auto w-full max-w-[1500px] space-y-7 p-5 sm:p-9">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div><p className="mb-2 text-xs font-semibold uppercase tracking-[.18em] text-emerald-800">Store operations</p>
        <h1 className="shop-display text-4xl tracking-tight sm:text-5xl">Executive Dashboard</h1></div>
      {can("products.write") && <CreateProductModal currency={india ? "inr" : "usd"} />}
    </header>
    {storeBrand.demo && <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">Demo workspace. All sample orders are synthetic and do not represent collected funds.</p>}
    <section aria-label="Overview metrics" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {metrics.filter(([, value]) => value !== null).map(([name, value, Icon]) => <article key={name} className="min-w-0 rounded-2xl border border-[#d9dfd5] bg-white p-4 sm:p-5">
        <Icon className="mb-4 size-5 text-emerald-800" aria-hidden />
        <p className="text-sm text-slate-600">{name}</p><p className="mt-1 break-words text-2xl font-semibold tabular-nums sm:text-3xl">{value}</p>
      </article>)}
    </section>
    <section aria-label="Operational totals" className="grid gap-3 sm:grid-cols-3">
      {[["Awaiting fulfillment", pending, "/admin/orders"], ["Low stock", low, "/admin/products?filter=low"],
        ["Out of stock", empty, "/admin/products?filter=empty"]].filter(([, count]) => count !== null).map(([name, count, href]) =>
        <Link key={name} href={String(href)} className="flex items-center justify-between rounded-xl border bg-[#e8ede5] p-4 hover:bg-[#dde7da]">
          <span>{name} <strong className="ml-2">{count}</strong></span><ArrowUpRight className="size-4" aria-hidden />
        </Link>)}
    </section>
    <div className="grid min-w-0 gap-5 xl:grid-cols-[1.7fr_1fr]">
      <section className="min-w-0 rounded-2xl border bg-white p-5">
        <header className="mb-4 flex items-center justify-between"><h2 className="text-lg font-semibold">Recent orders</h2><Link className="text-sm underline" href="/admin/orders">View orders</Link></header>
        {recent.length === 0 ? <p className="text-sm text-slate-600">No orders yet.</p> : <div className="overflow-x-auto">
          <table className="w-full min-w-[430px] text-left text-sm">
            <thead><tr className="border-b text-slate-600"><th scope="col" className="py-2">Order</th><th scope="col">Payment</th><th scope="col">Fulfillment</th><th scope="col">Total</th></tr></thead>
            <tbody>{recent.map((order) => <tr key={order.orderNumber} className="border-b last:border-0">
              <td className="py-3 font-medium">{order.orderNumber}</td><td>{order.paymentStatus.toLowerCase()}</td>
              <td>{order.fulfillmentStatus.toLowerCase()}</td><td>{formatMoney(order.totalAmount, order.currency)}</td>
            </tr>)}</tbody>
          </table>
        </div>}
      </section>
      <section className="rounded-2xl border bg-white p-5">
        <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold"><PackageCheck className="size-5 text-emerald-800" aria-hidden /> Recent activity</h2>
        {activity.length === 0 ? <p className="text-sm text-slate-600">No recorded staff activity.</p> : <ul className="divide-y">
          {activity.map((entry) => <li key={entry.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
            <span className="capitalize">{entry.action.toLowerCase().replaceAll("_", " ")}</span>
            <time dateTime={entry.createdAt.toISOString()} className="text-slate-600">{entry.createdAt.toLocaleDateString("en-US")}</time>
          </li>)}
        </ul>}
      </section>
    </div>
  </main>;
}
