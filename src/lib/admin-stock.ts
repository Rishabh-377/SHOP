import type { StaffGuard } from "./staff-security";
import { recordInventory } from "./inventory-movements";
import { staffAllowed } from "./staff-permissions";
import { stockTransaction } from "./stock-transaction";

export async function updateOnHandStock(productId: string, onHand: number, actorId: string, reason: string, guard: StaffGuard, expected?: number) {
  if (!Number.isInteger(onHand) || onHand < 0 || onHand > 2147483647 || reason.length < 3 || reason.length > 180) return false;
  return stockTransaction(async tx => {
    if (!await guard(tx) || !await staffAllowed(tx, actorId, "inventory.write")) return false;
    const current = await tx.product.findUnique({
      where: { id: productId }, select: { inventoryCount: true, reservedCount: true },
    });
    if (!current || onHand < current.reservedCount ||
        (expected !== undefined && current.inventoryCount + current.reservedCount !== expected)) return false;
    const delta = onHand - current.reservedCount - current.inventoryCount;
    if (!delta) return true;
    const changed = await tx.product.updateMany({
      where: { id: productId, inventoryCount: current.inventoryCount, reservedCount: current.reservedCount },
      data: { inventoryCount: { increment: delta } },
    });
    if (changed.count !== 1) return false;
    await recordInventory(tx, { productId, type: "ADJUSTMENT", availableDelta: delta, reservedDelta: 0, actorId, reason });
    await tx.auditLog.create({ data: { userId: actorId, action: "STOCK_ON_HAND_UPDATED", targetId: productId } });
    return true;
  });
}
