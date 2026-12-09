import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdminPage } from "@/lib/auth";
import { merchantCustomer } from "@/lib/merchant-customers";
import { hasStaffPermission } from "@/lib/staff-permissions";

export default async function CustomerDetails({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const staff = await requireAdminPage(`/admin/customers/${id}`, "customers.read");
  const customer = await merchantCustomer(id);
  if (!customer) notFound();
  const canSeeOrders = hasStaffPermission(staff.staffRole, "orders.read");
  const canReview = hasStaffPermission(staff.staffRole, "reconciliation.read");

  return <main className="max-w-5xl space-y-5 p-5 sm:p-9">
    <Link className="underline" href="/admin/customers">Back to customers</Link>
    <h1 className="text-3xl font-semibold">{customer.name || customer.email}</h1>
    <p>{customer.email} · {customer.emailVerifiedAt ? "Verified email" : "Unverified email"}</p>
    <p>Registered {customer.createdAt.toISOString().slice(0, 10)}</p>
    {customer.sample && <p>Synthetic demo records</p>}
    <p>For account recovery, direct the customer to <Link className="underline" href="/forgot-password">the customer password reset page</Link>.</p>
    {canSeeOrders && <section className="space-y-3">
      <h2 className="text-xl font-semibold">Recent orders</h2>
      {!customer.orders.length && <p>No orders linked to this account.</p>}
      <ul className="space-y-2">{customer.orders.map(order => <li key={order.id} className="rounded border bg-white p-3">
        <Link className="font-semibold underline" href={`/admin/orders?${new URLSearchParams({ q: order.orderNumber })}`}>{order.orderNumber}</Link>
        <p>{order.createdAt.toISOString().slice(0, 10)} · {order.paymentStatus} · {order.fulfillmentStatus} · {order._count.returns} returns</p>
        {canReview && order._count.refundExceptions > 0 && <Link className="underline" href="/admin/reconciliation?kind=refund">
          Review refund exceptions</Link>}
      </li>)}</ul>
    </section>}
  </main>;
}
