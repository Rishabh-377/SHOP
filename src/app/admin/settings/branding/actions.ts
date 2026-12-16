"use server";

import { revalidatePath } from "next/cache";
import { getCurrentAdmin } from "@/lib/auth";
import { prepareFreshGuard, staffMutationGuard } from "@/lib/staff-security";
import { editStorefront, publishStorefront } from "@/lib/storefront-publication";
import { saveStorefrontAsset, storefrontUploadMax } from "@/lib/storefront-assets";

type State = { message?: string; error?: string; version?: number } | null;
const permission = "settings.write";
function parseVersion(form: FormData) {
  const value = form.get("version");
  return typeof value === "string" && /^\d{1,10}$/.test(value) ? Number(value) : -1;
}
export async function saveBrandDraft(_state: State, form: FormData): Promise<State> {
  const staff = await getCurrentAdmin(permission);
  const body = form.get("profile");
  if (!staff || typeof body !== "string" || body.length > 30_000) return { error: "A current settings session and valid profile are required." };
  try {
    const result = await editStorefront(staff.userId, parseVersion(form), JSON.parse(body), staffMutationGuard(staff, permission));
    if ("message" in result) revalidatePath("/admin/settings/branding");
    return result;
  } catch { return { error: "The draft could not be saved. Check the profile and its image references." }; }
}
export async function uploadBrandAsset(form: FormData) {
  const staff = await getCurrentAdmin(permission);
  const file = form.get("asset");
  if (!staff || !(file instanceof File) || !file.size || file.size > storefrontUploadMax) return { error: "Choose a supported image under 768 KiB." };
  try {
    const image = await saveStorefrontAsset(new Uint8Array(await file.arrayBuffer()), staff.userId, staffMutationGuard(staff, permission));
    if (!image) return { error: "A current settings session is required." };
    revalidatePath("/admin/settings/branding");
    return { image };
  } catch { return { error: "The image was rejected. Check its format, dimensions, and library limits." }; }
}
export async function updateBrandPublication(_state: State, form: FormData): Promise<State> {
  const staff = await getCurrentAdmin(permission);
  const operation = form.get("operation");
  const revision = form.get("revision");
  if (!staff || (operation !== "publish" && operation !== "restore" && operation !== "reset") ||
    (operation === "restore" && (typeof revision !== "string" || !/^[a-z0-9]{8,64}$/.test(revision)))) {
    return { error: "Choose a valid publication operation." };
  }
  try {
    const fresh = await prepareFreshGuard(staff, permission, "STOREFRONT_" + operation.toUpperCase(),
      typeof revision === "string" ? revision : "store", form);
    if (!await publishStorefront(staff.userId, parseVersion(form), operation, typeof revision === "string" ? revision : null, fresh)) {
      return { error: "Use fresh credentials and reload any stale draft before publishing." };
    }
    revalidatePath("/", "layout");
    revalidatePath("/admin/settings/branding");
    return { message: "The public storefront was updated." };
  } catch { return { error: "Publication was rejected. Check the draft and its images." }; }
}
