"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { getCurrentCustomer } from "@/lib/auth";
import { findAccessibleOrder, hasGuestAccess } from "@/lib/order-access";
import { requestReturn, returnReasons } from "@/lib/returns";
import { takeLimit, trustedClient } from "@/lib/shared-rate-limit";

const input = z.object({ reference: z.string().regex(/^[\w-]{1,128}$/), key: z.uuid(),
  reason: z.enum(returnReasons), comment: z.string().trim().max(500).optional() });

export async function submitReturn(_state: { message?: string; error?: string } | null, form: FormData) {
  const parsed = input.safeParse(Object.fromEntries(form));
  const refused = { error: "The order or quantities are ineligible, or the items already have a return request." };
  if (!parsed.success) return refused;
  const { reference, ...details } = parsed.data;
  const source = trustedClient(await headers());
  const customer = await getCurrentCustomer();
  if (!await takeLimit("return-origin", source, 30, 300) ||
      !await takeLimit("return-order", reference, 8, 300)) return refused;
  const items = [];
  for (const [name, value] of form.entries()) {
    if (!name.startsWith("qty-") || value === "" || value === "0") continue;
    if (typeof value !== "string" || !/^\d{1,4}$/.test(value) || items.length >= 30) return refused;
    items.push({ itemId: name.slice(4), quantity: Number(value) });
  }
  try {
    const order = await findAccessibleOrder(reference);
    const access = await hasGuestAccess(reference) ? { guestReference: reference } :
      customer ? { customerId: customer.userId } : null;
    if (!order || !access) return refused;
    const created = await requestReturn({ ...details, orderId: order.id, access, items });
    if (!created) return refused;
    revalidatePath(`/orders/${reference}`);
    revalidatePath("/admin/returns");
    return { message: "Return request received for merchant review." };
  } catch {
    return refused;
  }
}
