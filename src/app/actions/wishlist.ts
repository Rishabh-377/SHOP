"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { getCurrentCustomer } from "@/lib/auth";
import { catalogImage } from "@/lib/catalog-images";
import { stockTransaction } from "@/lib/stock-transaction";
import { takeLimit } from "@/lib/shared-rate-limit";

const productId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const command = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("sync"), ids: z.array(productId).max(100) }),
  z.object({ kind: z.literal("add"), id: productId }),
  z.object({ kind: z.literal("remove"), id: productId }),
  z.object({ kind: z.literal("clear") }),
]);

export async function updateAccountWishlist(expectedOwner: string, input: unknown) {
  const session = await getCurrentCustomer();
  const parsed = command.safeParse(input);
  if (!session || session.userId !== expectedOwner || !parsed.success ||
      !await takeLimit("wishlist", session.userId, 120, 60)) return null;
  const userId = session.userId;
  const operation = parsed.data;

  try {
    const result = await stockTransaction(async (tx) => {
      if (operation.kind === "clear" || operation.kind === "remove") {
        await tx.wishlistItem.deleteMany({
          where: { userId, ...(operation.kind === "remove" ? { productId: operation.id } : {}) },
        });
      } else {
        const ids = operation.kind === "sync" ? [...new Set(operation.ids)] : [operation.id];
        if (ids.length) {
          const existing = await tx.wishlistItem.findMany({ where: { userId }, select: { productId: true } });
          const seen = new Set(existing.map((row) => row.productId));
          const active = await tx.product.findMany({ where: { id: { in: ids.filter((id) => !seen.has(id)) }, isActive: true },
            orderBy: { id: "asc" }, select: { id: true } });
          const additions = active.slice(0, Math.max(0, 100 - seen.size));
          if (additions.length) await tx.wishlistItem.createMany({ data: additions.map(({ id }) => ({ userId, productId: id })) });
        }
      }
      return tx.wishlistItem.findMany({
        where: { userId, product: { isActive: true } }, orderBy: { createdAt: "desc" },
        select: { product: { select: { id: true, slug: true, title: true, description: true, imageUrl: true,
          inventoryCount: true, priceInCents: true, currency: true } } },
      });
    }, true);
    if (operation.kind !== "sync" || operation.ids.length) revalidatePath("/account");
    return result.map(({ product }) => ({ ...product, imageUrl: catalogImage(product.slug, product.imageUrl) }));
  } catch {
    return null;
  }
}
