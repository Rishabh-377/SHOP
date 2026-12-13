"use client";

import { useActionState, useState } from "react";
import { updateOrderFulfillmentStatus } from "@/app/admin/actions";
import type { FulfillmentStatus } from "@/types/enums";

const carriers = ["USPS", "UPS", "FedEx", "DHL", "India Post", "Other"];

export function OrderFulfillmentButton({ orderId, currentStatus, options }: {
  orderId: string; currentStatus: string; options: FulfillmentStatus[];
}) {
  const [selected, setSelected] = useState<FulfillmentStatus | "">("");
  const [result, action, pending] = useActionState(async (_state: { error?: string; success?: boolean } | null, form: FormData) => {
    if (!selected || form.get("confirm") !== "yes") return { error: "Choose and confirm a change." };
    const response = await updateOrderFulfillmentStatus(orderId, selected, {
      carrier: String(form.get("carrier") ?? ""), tracking: String(form.get("tracking") ?? "").trim(),
      note: String(form.get("note") ?? "").trim(),
    });
    if (response.success) setSelected("");
    return response;
  }, null);
  return <div className="space-y-2 text-left">
    <p className="text-sm capitalize">{currentStatus.toLowerCase().replaceAll("_", " ")}</p>
    {!!options.length && <details><summary className="cursor-pointer underline">Change fulfillment</summary>
      <form action={action} className="mt-2 grid min-w-48 gap-2">
        <label className="grid">Next status<select value={selected} onChange={e => setSelected(e.target.value as FulfillmentStatus)}
          className="rounded border p-2" required><option value="">Choose status</option>
          {options.map(status => <option key={status} value={status}>{status.toLowerCase().replaceAll("_", " ")}</option>)}</select></label>
        {selected === "SHIPPED" && <>
          <label className="grid">Carrier<select name="carrier" required className="rounded border p-2">
            {carriers.map(carrier => <option key={carrier}>{carrier}</option>)}</select></label>
          <label className="grid">Tracking reference<input name="tracking" maxLength={80} required className="rounded border p-2" /></label>
        </>}
        <label className="grid">Private staff note<textarea name="note" maxLength={500} className="rounded border p-2" /></label>
        <label><input name="confirm" type="checkbox" value="yes" required /> Confirm change</label>
        <button disabled={pending} className="rounded bg-slate-900 p-2 text-white">Save fulfillment</button>
      </form>
    </details>}
    {result?.error && <p role="alert">{result.error}</p>}
    {result && "success" in result && result.success && <p role="status">Fulfillment recorded.</p>}
  </div>;
}
