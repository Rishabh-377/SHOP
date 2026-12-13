import type { Coupon } from "@/generated/prisma/client";
import { requireAdminPage } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { saveCoupon } from "@/app/admin/catalog-actions";

export const dynamic = "force-dynamic";

function CouponForm({ coupon, currency }: { coupon?: Coupon; currency: string }) {
  return (
    <form action={saveCoupon} className="grid gap-4 rounded-xl border bg-white p-4 sm:grid-cols-2 xl:grid-cols-3">
      <input type="hidden" name="id" value={coupon?.id ?? ""} />
      <input type="hidden" name="currency" value={currency} />
      {coupon && <>
        <input type="hidden" name="revision" value={coupon.updatedAt.toISOString()} />
        <input type="hidden" name="expected" value={JSON.stringify({ discountType: coupon.discountType,
          discountValue: coupon.discountValue, minOrderInCents: coupon.minOrderInCents, isActive: coupon.isActive })} />
      </>}
      <label className="grid gap-1 text-sm">Code<input className="rounded-md border p-2" name="code" defaultValue={coupon?.code} required maxLength={32} /></label>
      <label className="grid gap-1 text-sm">Discount type<select className="rounded-md border p-2" name="discountType" defaultValue={coupon?.discountType ?? "FIXED"}>
        <option value="FIXED">Fixed amount</option><option value="PERCENTAGE">Percentage</option>
      </select></label>
      <label className="grid gap-1 text-sm">Discount ({currency === "inr" ? "paise" : "cents"} or percentage)<input className="rounded-md border p-2" type="number" min="1" name="discountValue" defaultValue={coupon?.discountValue} required /></label>
      <label className="grid gap-1 text-sm">Minimum order ({currency === "inr" ? "paise" : "cents"})<input className="rounded-md border p-2" type="number" min="0" name="minimum" defaultValue={coupon?.minOrderInCents ?? 0} /></label>
      <label className="grid gap-1 text-sm">Use limit<input className="rounded-md border p-2" type="number" min={Math.max(coupon?.currentUses ?? 0, 1)} name="limit" defaultValue={coupon?.maxUses ?? ""} /></label>
      <label className="grid gap-1 text-sm">Expiry date (UTC)<input className="rounded-md border p-2" type="date" name="expiration" defaultValue={coupon?.expiresAt?.toISOString().slice(0, 10)} /></label>
      <label className="flex items-center gap-2"><input type="checkbox" name="isActive" defaultChecked={coupon?.isActive ?? true} /> Enabled</label>
      <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm text-white">{coupon ? "Save coupon" : "Create coupon"}</button>
    </form>
  );
}

export default async function AdminCouponsPage({ searchParams }: { searchParams: Promise<{ result?: string }> }) {
  await requireAdminPage("/admin/coupons", "coupons.write");
  const { result } = await searchParams;
  const india = await prisma.indianCommerceSettings.findUnique({ where: { id: "store" }, select: { id: true } });
  const coupons = await prisma.coupon.findMany({ orderBy: { createdAt: "desc" } });
  return (
    <main className="space-y-6 p-5 sm:p-9">
      <h1 className="text-3xl font-semibold">Coupons</h1>
      {result && <p role="status">{result === "saved" ? "Coupon saved." : "Coupon could not be saved. Reload the form and check the currency, code, discount, and existing uses."}</p>}
      <h2 className="text-lg font-semibold">New coupon</h2>
      <CouponForm currency={india ? "inr" : "usd"} />
      <h2 className="text-lg font-semibold">Existing coupons</h2>
      {coupons.length === 0 && <p>No coupons yet.</p>}
      {coupons.map((coupon) => <details key={coupon.id} className="rounded-xl border bg-white p-4">
        <summary className="cursor-pointer font-medium">{coupon.code} · {coupon.isActive ? "Enabled" : "Disabled"} · {coupon.currentUses} uses</summary>
        <div className="mt-3"><CouponForm coupon={coupon} currency={coupon.currency} /></div>
      </details>)}
    </main>
  );
}
