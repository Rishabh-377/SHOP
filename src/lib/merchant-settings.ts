import { bundledPublicDemo } from "../../scripts/public-demo-config.cjs";
import type { FreshGuard } from "./staff-security";
import { cache } from "react";
import { z } from "zod";
import { prisma } from "./prisma";
import { staffAllowed } from "./staff-permissions";
import { stockTransaction } from "./stock-transaction";
import { storeBrand } from "./store-brand";

const plain = (max: number, min = 0) => z.string().trim().min(min).max(max).refine(
  value => !/[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value),
);
const supportEmail = z.union([z.literal(""), z.string().max(254).email().regex(/^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+$/)]);
export const merchantSettingsSchema = z.object({
  name: plain(70, 2), headline: plain(130, 2), supportEmail,
  contact: plain(300), businessAddress: plain(500), announcement: plain(180), returnPolicy: plain(2200),
  shippingPolicy: plain(2200), orderNotificationPreference: z.boolean(),
  lowStockDefault: z.number().int().min(0).max(999999),
  reportingOffsetMinutes: z.number().int().min(-720).max(840).multipleOf(15),
});
export type MerchantSettings = z.output<typeof merchantSettingsSchema>;

const defaults: MerchantSettings = {
  name: storeBrand.name, headline: storeBrand.headline,
  supportEmail: supportEmail.safeParse(storeBrand.supportEmail).data ?? "",
  contact: "", businessAddress: "", announcement: "", returnPolicy: "", shippingPolicy: "",
  orderNotificationPreference: false, lowStockDefault: 5, reportingOffsetMinutes: 0,
};

export const getCatalogCurrency = cache(async () => bundledPublicDemo() || await prisma.indianCommerceSettings.findUnique({
  where: { id: "store" }, select: { id: true },
}) ? "inr" : "usd");

export const getMerchantSettings = cache(async (): Promise<MerchantSettings> => {
  if (bundledPublicDemo()) return defaults;
  const settings = await prisma.merchantSettings.findUnique({ where: { id: "store" } });
  return settings ?? defaults;
});

export async function getPublicStore() {
  const { name, headline, supportEmail, contact, businessAddress, announcement, returnPolicy, shippingPolicy } = await getMerchantSettings();
  return { ...storeBrand, name, headline, supportEmail, contact, businessAddress, announcement, returnPolicy, shippingPolicy };
}

export async function saveMerchantSettings(input: unknown, actor: string, guard: FreshGuard) {
  const validated = merchantSettingsSchema.safeParse(input);
  if (!validated.success) return false;
  return stockTransaction(async tx => {
    if (!await guard(tx) || !await staffAllowed(tx, actor, "settings.write")) return false;
    await tx.merchantSettings.upsert({ where: { id: "store" }, update: validated.data,
      create: { id: "store", ...validated.data } });
    await tx.auditLog.create({ data: { userId: actor, action: "STORE_SETTINGS_UPDATED", targetId: "store" } });
    return true;
  }, true);
}
