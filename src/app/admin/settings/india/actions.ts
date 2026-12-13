"use server";

import { revalidatePath } from "next/cache";
import type { IdentityResult } from "@/app/actions/identity";
import { getCurrentAdmin } from "@/lib/auth";
import { addTaxClassification, saveIndianCommerce } from "@/lib/indian-commerce";
import { prepareFreshGuard } from "@/lib/staff-security";

export async function saveDomesticSettings(_: IdentityResult, form: FormData): Promise<IdentityResult> {
  const staff = await getCurrentAdmin("settings.write");
  const raw = form.get("configuration");
  if (!staff || typeof raw !== "string" || raw.length > 350_000) return { error: "Settings are unavailable." };
  try {
    const config = JSON.parse(raw);
    const cutover = form.get("cutover");
    if (typeof cutover === "string" && cutover.length > 50_000) return { error: "Cutover plan is too large." };
    const conversion = typeof cutover === "string" && cutover.trim() ? JSON.parse(cutover) : undefined;
    const guard = await prepareFreshGuard(staff, "settings.write", "INDIAN_COMMERCE_UPDATE", "store", form);
    if (!await saveIndianCommerce(config, staff.userId, guard, conversion)) {
      return { error: "Review the configuration, existing commerce history, and fresh verification." };
    }
    revalidatePath("/", "layout");
    return { message: "Indian commerce configuration saved." };
  } catch {
    return { error: "Could not save this configuration. Review the JSON and try again." };
  }
}

export async function saveClassification(_: IdentityResult, form: FormData): Promise<IdentityResult> {
  const staff = await getCurrentAdmin("settings.write");
  const productId = form.get("productId");
  const raw = form.get("classification");
  if (!staff || typeof productId !== "string" || !/^[\w-]{1,128}$/.test(productId) ||
      typeof raw !== "string" || raw.length > 2000) return { error: "Classification is unavailable." };
  try {
    const classification = JSON.parse(raw);
    const guard = await prepareFreshGuard(staff, "settings.write", "PRODUCT_TAX_CLASSIFICATION_ADD", productId, form);
    if (!await addTaxClassification(productId, classification, staff.userId, guard)) {
      return { error: "Review the classification, effective date, and fresh verification." };
    }
    revalidatePath("/admin/settings/india");
    return { message: "Tax classification added." };
  } catch {
    return { error: "Could not save the classification. Review the JSON and try again." };
  }
}
