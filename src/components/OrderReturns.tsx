import { randomUUID } from "node:crypto";
import { submitReturn } from "@/app/actions/returns";
import { IdentityForm } from "@/components/IdentityForm";
import { canRequestReturn, returnReasons, visibleReturns } from "@/lib/returns";

export async function OrderReturns({ reference, order }: { reference: string; order: {
  id: string; createdAt: Date; deliveredAt: Date | null; paymentStatus: string; fulfillmentStatus: string;
  items: Array<{ id: string; quantity: number; product: { title: string } }>;
} }) {
  const history = await visibleReturns(order.id);
  const instructions = process.env.SHOP_RETURN_INSTRUCTIONS?.trim().slice(0, 500);
  return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
    <h2 className="text-lg font-semibold">Returns</h2>
    {instructions && <p className="whitespace-pre-wrap text-sm">{instructions}</p>}
    {canRequestReturn(order) ? <details><summary className="cursor-pointer underline">Request a return</summary>
      <p className="mt-2 text-sm">Requests are subject to merchant review. Submitting a request does not issue a refund.</p>
      <IdentityForm action={submitReturn} submit="Submit return request">
        <input type="hidden" name="reference" value={reference} />
        <input type="hidden" name="key" value={randomUUID()} />
        {order.items.map(item => <label key={item.id} className="flex flex-wrap items-center justify-between gap-2">
          <span>{item.product.title} · {item.quantity} purchased</span>
          <input aria-label={`Quantity to return for ${item.product.title}`} className="w-24 rounded border p-2"
            name={`qty-${item.id}`} type="number" min={0} max={item.quantity} defaultValue={0} />
        </label>)}
        <label>Reason <select name="reason" className="rounded border p-2">{returnReasons.map(reason =>
          <option key={reason} value={reason}>{reason.toLowerCase().replaceAll("_", " ")}</option>)}</select></label>
        <label className="grid">Comment <textarea name="comment" maxLength={500} className="rounded border p-2" /></label>
      </IdentityForm>
    </details> : <p className="text-sm">Online returns are unavailable for this order. Contact the store about eligibility.</p>}
    {!history.length && <p className="text-sm">No return requests for this order.</p>}
    <ul className="space-y-3">{history.map(entry => <li key={entry.id} className="rounded border p-3 text-sm">
      <p>{entry.createdAt.toLocaleDateString("en-US")} · {entry.status.toLowerCase().replaceAll("_", " ")}</p>
      <ul>{entry.items.map((item, index) => <li key={index}>{item.quantity} × {item.orderItem.product.title}</li>)}</ul>
      {entry.response && <p className="mt-2">{entry.response}</p>}
    </li>)}</ul>
  </section>;
}
