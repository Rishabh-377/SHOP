import { getPublicStore } from "@/lib/merchant-settings";
import { AdminSidebar } from "@/components/admin/AdminSidebar";

export const metadata = {
  title: "Merchant dashboard",
  description: "Secure e-commerce administrative management portal",
};

import { getCurrentAdmin } from "@/lib/auth";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [staff, storeBrand] = await Promise.all([getCurrentAdmin(undefined, true), getPublicStore()]);
  return (
    <div className="min-h-screen bg-[#f4f6f1] flex flex-col md:flex-row">
      {staff && <AdminSidebar storeName={storeBrand.name} permissions={staff.mustChangePassword ? [] : staff.permissions} />}
      <div className="flex-1 flex flex-col min-w-0 overflow-y-auto">
        {storeBrand.demo && <p className="bg-amber-100 px-5 py-2 text-sm text-amber-950">Local demo · Synthetic orders · Payments disabled</p>}
        {children}
      </div>
    </div>
  );
}
