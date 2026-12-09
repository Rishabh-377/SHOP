"use server";

import { revalidatePath } from "next/cache";
import type { IdentityResult } from "@/app/actions/identity";
import { getCurrentAdmin } from "@/lib/auth";
import { saveMerchantSettings } from "@/lib/merchant-settings";

export async function updateMerchantSettings(_: IdentityResult, form: FormData): Promise<IdentityResult> {
  const staff = await getCurrentAdmin("settings.write");
  if (!staff) return { error: "You cannot update store settings." };
  const wholeNumber = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" && /^-?\d{1,6}$/.test(value) ? Number(value) : NaN;
  };
  const updated = await saveMerchantSettings({
    name: form.get("name"), headline: form.get("headline"), supportEmail: form.get("supportEmail"),
    contact: form.get("contact"), businessAddress: form.get("businessAddress"), announcement: form.get("announcement"),
    returnPolicy: form.get("returnPolicy"), shippingPolicy: form.get("shippingPolicy"),
    lowStockDefault: wholeNumber("lowStockDefault"), reportingOffsetMinutes: wholeNumber("reportingOffsetMinutes"),
    orderNotificationPreference: form.get("orderNotificationPreference") === "on",
  }, staff.userId);
  if (!updated) return { error: "Check the text, email, stock threshold and reporting offset." };
  revalidatePath("/", "layout");
  return { message: "Store settings saved." };
}
