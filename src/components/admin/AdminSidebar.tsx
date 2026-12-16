"use client";

import Link from "next/link";
import type { Permission } from "@/lib/staff-permissions";
import { usePathname } from "next/navigation";
import { logoutAdmin } from "@/app/admin/actions";
import {
  LayoutDashboard,
  ShoppingBag,
  Package,
  FolderTree,
  Users,
  Tag,
  ExternalLink,
  LogOut,
  ShieldCheck,
} from "lucide-react";

export function AdminSidebar({ permissions, storeName }: { permissions: readonly Permission[]; storeName: string }) {
  const pathname = usePathname();

  const navigation: Array<{name: string; href: string; permission: Permission; icon: typeof Package; current: boolean}> = [
    {
      name: "Overview", permission: "overview",
      href: "/admin",
      icon: LayoutDashboard,
      current: pathname === "/admin",
    },
    {
      name: "Orders", permission: "orders.read",
      href: "/admin/orders",
      icon: ShoppingBag,
      current: pathname.startsWith("/admin/orders"),
    },
    {
      name: "Products", permission: "products.read",
      href: "/admin/products",
      icon: Package,
      current: pathname.startsWith("/admin/products"),
    },
    { name: "Returns", permission: "returns.read", href: "/admin/returns", icon: Package, current: pathname === "/admin/returns" },
    { name: "Refunds", permission: "refunds.read", href: "/admin/refunds", icon: ShoppingBag, current: pathname === "/admin/refunds" },
    { name: "Payments", permission: "reconciliation.read", href: "/admin/payments", icon: ShoppingBag, current: pathname === "/admin/payments" },
    { name: "Reconciliation", permission: "reconciliation.read", href: "/admin/reconciliation", icon: ShieldCheck, current: pathname === "/admin/reconciliation" },
    { name: "Analytics", href: "/admin/analytics", permission: "finance.read", icon: LayoutDashboard, current: pathname === "/admin/analytics" },
    { name: "Inventory", href: "/admin/inventory", permission: "inventory.read", icon: Package, current: pathname === "/admin/inventory" },
    { name: "Staff", href: "/admin/staff", permission: "staff.write", icon: Users, current: pathname === "/admin/staff" },
    { name: "Categories", permission: "categories.write", href: "/admin/categories", icon: FolderTree, current: pathname.startsWith("/admin/categories") },
    {
      name: "Customers", permission: "customers.read",
      href: "/admin/customers",
      icon: Users,
      current: pathname.startsWith("/admin/customers"),
    },
    {
      name: "Coupons", permission: "coupons.write",
      href: "/admin/coupons",
      icon: Tag,
      current: pathname.startsWith("/admin/coupons"),
    },
    { name: "Activity", href: "/admin/activity", permission: "audit.read", icon: ShieldCheck, current: pathname === "/admin/activity" },
    { name: "Security", permission: "overview", href: "/admin/staff/security", icon: Tag, current: pathname === "/admin/staff/security" },
    { name: "Settings", href: "/admin/settings", permission: "settings.write", icon: Tag, current: pathname === "/admin/settings" },
  ];

  return (
    <aside className="w-full md:w-64 bg-[#20352b] text-slate-200 flex-shrink-0 flex flex-col md:min-h-screen">
      {/* Brand Header */}
      <div className="p-6 border-b border-[#416050] flex items-center justify-between">
        <div className="flex items-center space-x-2.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-800 flex items-center justify-center text-white font-black text-sm">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <span className="text-base font-extrabold text-white tracking-tight">
              {storeName} Admin
            </span>
            <span className="block text-[10px] text-emerald-200 font-medium uppercase tracking-wider">
              Control Panel
            </span>
          </div>
        </div>
      </div>

      {/* Navigation Links */}
      <nav aria-label="Administration" className="flex flex-wrap gap-1 px-3 py-3 md:flex-1 md:flex-col md:px-4 md:py-6">
        {navigation.filter(item => permissions.includes(item.permission)).map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.name}
              href={item.href}
              aria-current={item.current ? "page" : undefined}
              className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                item.current
                  ? "bg-[#416650] text-white shadow-sm"
                  : "text-slate-200 hover:bg-slate-800 hover:text-slate-200"
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.name}</span>
            </Link>
          );
        })}

        <Link href="/admin/staff/security" className="px-3.5 py-2 text-sm underline">Staff password</Link>
        <div className="md:mt-5 md:border-t md:border-[#416050] md:pt-4">
          <span className="hidden px-3 text-[11px] font-semibold text-slate-300 uppercase tracking-wider md:block md:mb-2">
            Store Navigation
          </span>
          <Link
            href="/"
            target="_blank"
            className="flex items-center gap-3 px-3.5 py-2 rounded-xl text-sm font-medium text-slate-200 hover:bg-slate-800 hover:text-slate-200 transition-colors"
          >
            <ExternalLink className="w-4 h-4" />
            <span>Storefront View</span>
          </Link>
        </div>
      </nav>

      {/* Admin User / Logout Footer */}
      <div className="p-4 border-t border-[#416050] bg-slate-950/40">
        <form action={logoutAdmin}>
          <button
            type="submit"
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-200 hover:bg-red-500/10 hover:text-red-400 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </form>
      </div>
    </aside>
  );
}
