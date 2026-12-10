import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "./prisma";

export const defaultLowStock = 5;
export function lowStockWhere(fallback = defaultLowStock): Prisma.ProductWhereInput {
  return { isActive: true, inventoryCount: { gt: 0 }, OR: [
    { lowStockThreshold: null, inventoryCount: { lte: fallback } },
    { lowStockThreshold: { not: null }, inventoryCount: { lte: prisma.product.fields.lowStockThreshold } },
  ] };
}
