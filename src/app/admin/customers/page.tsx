import { requireAdminPage } from "@/lib/auth";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { formatPrice } from "@/lib/utils";
import { Users, Mail, ShoppingBag, Calendar, ArrowLeft } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function AdminCustomersPage() {
  await requireAdminPage("/admin/customers", "customers.read");
  const customers = await prisma.user.findMany({
    where: { role: "CUSTOMER" },
    orderBy: { createdAt: "desc" },
    include: {
      orders: true,
      addresses: true,
    },
  });

  return (
    <div className="p-6 sm:p-10 space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
          Customer Accounts Directory
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Review registered customer accounts, aggregate spending, order histories, and saved shipping destinations.
        </p>
      </div>

      <div className="rounded-3xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
        {customers.length === 0 ? (
          <div className="p-12 text-center text-slate-400">
            <Users className="w-12 h-12 mx-auto text-slate-300 mb-3" />
            <p className="text-sm font-semibold text-slate-900">No customer accounts registered yet</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-600">
              <thead className="bg-slate-50 text-xs uppercase font-semibold text-slate-500 border-b border-slate-200/80">
                <tr>
                  <th scope="col" className="px-6 py-4">Customer</th>
                  <th scope="col" className="px-6 py-4">Contact</th>
                  <th scope="col" className="px-6 py-4">Total Orders</th>
                  <th scope="col" className="px-6 py-4">Lifetime Spend</th>
                  <th scope="col" className="px-6 py-4">Joined Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customers.map((c) => {
                  const paidOrders = c.orders.filter((o) => o.paymentStatus === "PAID");
                  const totalSpent = paidOrders.reduce((sum, o) => sum + o.totalAmount, 0);

                  return (
                    <tr key={c.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="px-6 py-4">
                        <div className="font-bold text-slate-900">{c.name || "Customer"}</div>
                        <div className="text-xs text-slate-400 font-mono">ID: {c.id.slice(-8)}</div>
                      </td>
                      <td className="px-6 py-4 text-xs">
                        <div>{c.email}</div>
                        {c.phone && <div className="text-slate-400 mt-0.5">{c.phone}</div>}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span className="font-semibold text-slate-900">{c.orders.length} order(s)</span>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span className="font-bold text-indigo-600">{formatPrice(totalSpent)}</span>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-xs text-slate-400">
                        {new Date(c.createdAt).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
