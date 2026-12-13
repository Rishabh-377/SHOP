"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentAdmin } from "@/lib/auth";
import { authorizeStaffMutation } from "@/lib/staff-security";
import { catalogCurrency } from "@/lib/indian-commerce";
import { catalogPriceLimit } from "@/lib/money";
import { stockTransaction } from "@/lib/stock-transaction";

export async function saveLowStockThreshold(form: FormData) {
  const operator = await getCurrentAdmin("inventory.write");
  const id = form.get("productId");
  const threshold = form.get("threshold");
  if (!operator || typeof id !== "string" || !/^[\w-]{1,128}$/.test(id) ||
      typeof threshold !== "string" || (threshold !== "" && !/^\d{1,6}$/.test(threshold))) return;
  await stockTransaction(async tx => {
    if (!await authorizeStaffMutation(tx, operator, "inventory.write")) return;
    const changed = await tx.product.updateMany({ where: { id }, data: { lowStockThreshold: threshold === "" ? null : Number(threshold) } });
    if (changed.count) await tx.auditLog.create({ data: { userId: operator.userId, action: "STOCK_THRESHOLD_UPDATED", targetId: id } });
  });
  revalidatePath("/admin/products");
  revalidatePath("/admin/inventory");
}

export async function setBulkProductStatus(form: FormData) {
  const operator = await getCurrentAdmin("products.write");
  const idList = [...new Set(form.getAll("productId"))];
  const status = form.get("status");
  if (!operator || !idList.length || idList.length > 25 || !idList.every(id => typeof id === "string" && /^[\w-]{1,128}$/.test(id)) ||
      (status !== "activate" && status !== "archive") || form.get("confirm") !== "yes") redirect("/admin/products?bulk=invalid");
  const allowed = await stockTransaction(async tx => {
    if (!await authorizeStaffMutation(tx, operator, "products.write")) return false;
    const ids = idList.map(String);
    if (status === "activate") {
      const currency = await catalogCurrency(tx);
      if (await tx.product.count({ where: { id: { in: ids }, isActive: false,
        OR: [{ currency: { not: currency } }, { priceInCents: { lt: 1 } }, { priceInCents: { gt: catalogPriceLimit[currency] } }],
      } })) return false;
    }
    const result = await tx.product.updateMany({ where: { id: { in: ids }, isActive: status !== "activate" }, data: { isActive: status === "activate" } });
    if (result.count) await tx.auditLog.create({ data: { userId: operator.userId, action: status === "activate" ? "CATALOG_BULK_ACTIVATED" : "CATALOG_BULK_ARCHIVED",
      details: JSON.stringify({ ids, changed: result.count }) } });
    return true;
  });
  if (!allowed) redirect("/admin/products?bulk=invalid");
  revalidatePath("/");
  redirect("/admin/products?bulk=updated");
}
