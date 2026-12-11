"use client";

import { useState } from "react";
import type { ChangeEvent } from "react";
import { FreshCredentials } from "@/components/admin/FreshCredentials";
import { IdentityForm } from "@/components/IdentityForm";
import type { MerchantSettings } from "@/lib/merchant-settings";
import { updateMerchantSettings } from "./actions";

export function MerchantSettingsForm({ settings }: { settings: MerchantSettings }) {
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(settings).map(([name, value]) => [name, String(value)])));
  const [notifications, setNotifications] = useState(settings.orderNotificationPreference);
  const input = (name: keyof MerchantSettings) => ({
    name, value: draft[name],
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const value = event.target.value;
      setDraft(previous => ({ ...previous, [name]: value }));
    },
  });
  return <IdentityForm action={updateMerchantSettings} submit="Save store settings">
    <label className="grid gap-1">Store name<input className="rounded border p-2" {...input("name")} maxLength={70} required /></label>
    <label className="grid gap-1">Homepage headline<input className="rounded border p-2" {...input("headline")} maxLength={130} required /></label>
    <label className="grid gap-1">Support email<input type="email" className="rounded border p-2" {...input("supportEmail")} maxLength={254} /></label>
    {([
      ["contact", "Public contact information", 300], ["businessAddress", "Public business address", 500],
      ["announcement", "Store announcement", 180], ["returnPolicy", "Return policy", 2200],
      ["shippingPolicy", "Shipping policy", 2200],
    ] as const).map(([field, title, max]) => <label className="grid gap-1" key={field}>
      {title}<textarea className="rounded border p-2" {...input(field)} maxLength={max} /></label>)}
    <label className="grid gap-1">Default low-stock threshold
      <input className="rounded border p-2" {...input("lowStockDefault")} type="number" min={0} max={999999} required />
    </label>
    <label className="grid gap-1">Reporting timezone offset from UTC in minutes
      <input className="rounded border p-2" {...input("reportingOffsetMinutes")} type="number" min={-720} max={840} step={15} required
        aria-describedby="reporting-offset" />
    </label>
    <p id="reporting-offset" className="text-sm">A fixed offset applies all year. Adjust it if your business follows daylight saving time.</p>
    <label><input type="checkbox" name="orderNotificationPreference" checked={notifications} onChange={event => setNotifications(event.target.checked)} /> Enable order notifications when delivery is configured</label>
    <p className="text-sm">This stores your preference. Order notification delivery has no configured provider.</p>
      <FreshCredentials />
  </IdentityForm>;
}
