import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

export async function updateOnHandStock(productId: string, onHand: number, details?: Prisma.ProductUpdateManyMutationInput) {
  const current = await prisma.product.findUnique({
    where: { id: productId }, select: { inventoryCount: true, reservedCount: true },
  });
  if (!current || onHand < current.reservedCount) return false;
  const changed = await prisma.product.updateMany({
    where: { id: productId, inventoryCount: current.inventoryCount, reservedCount: current.reservedCount },
    data: { ...details, inventoryCount: onHand - current.reservedCount },
  });
  return changed.count === 1;
}
