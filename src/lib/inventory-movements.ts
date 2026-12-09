import type { Prisma } from "@/generated/prisma/client";

type InventoryEvent = {
  productId: string; type: "INITIAL" | "ADJUSTMENT" | "RESERVE" | "CAPTURE" | "RELEASE" | "RETURN";
  availableDelta: number; reservedDelta: number; reason: string; actorId?: string; reference?: string;
};

export async function recordInventory(tx: Prisma.TransactionClient, event: InventoryEvent) {
  await tx.inventoryMovement.create({ data: event, select: { id: true } });
}
