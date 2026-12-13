import { guestOrderScope } from "./order-reference";
import type { StaffGuard } from "./staff-security";
import { recordInventory } from "./inventory-movements";
import { staffAllowed, type Permission } from "./staff-permissions";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "./prisma";
import { logger } from "./logger";
import { lockOrder } from "./refunds";
import { stockTransaction } from "./stock-transaction";

export const returnReasons = ["DAMAGED", "WRONG_ITEM", "NO_LONGER_NEEDED", "OTHER"] as const;
export const dispositions = ["RESELLABLE", "DAMAGED", "NON_RESTOCKABLE", "UNDER_REVIEW"] as const;
export const reviewStages = ["APPROVE", "REJECT", "AWAIT_RETURN", "RECEIVE", "COMPLETE_INSPECTION", "RESOLVE"] as const;
type Stage = typeof reviewStages[number];

export function canRequestReturn(order: {
  paymentStatus: string; fulfillmentStatus: string; createdAt: Date; deliveredAt: Date | null;
}, now = new Date()) {
  const configured = Number(process.env.SHOP_RETURN_WINDOW_DAYS || "30");
  const days = Number.isInteger(configured) && configured >= 0 && configured <= 365 ? configured : 30;
  const start = order.deliveredAt ?? order.createdAt;
  return order.paymentStatus === "PAID" && order.fulfillmentStatus === "DELIVERED" && days > 0 &&
    start <= now && now.getTime() - start.getTime() <= days * 86_400_000;
}

type ReturnAccess = { customerId: string } | { guestReference: string };
type ItemClaim = { itemId: string; quantity: number };

export async function requestReturn(input: { orderId: string; access: ReturnAccess; key: string;
  reason: typeof returnReasons[number]; comment?: string; items: ItemClaim[];
}) {
  if (!returnReasons.includes(input.reason) || (input.comment?.length ?? 0) > 500 ||
      !/^[a-f0-9-]{36}$/.test(input.key) || !input.items.length || input.items.length > 30 ||
      new Set(input.items.map(item => item.itemId)).size !== input.items.length ||
      input.items.some(item => !Number.isInteger(item.quantity) || item.quantity <= 0 || item.quantity > 1000)) return null;
  return stockTransaction(async tx => {
    if (!await lockOrder(tx, input.orderId)) return null;
    const ownership = "customerId" in input.access ? { userId: input.access.customerId } :
      guestOrderScope(input.access.guestReference);
    const order = await tx.order.findFirst({ where: { id: input.orderId, ...ownership } });
    if (!order) return null;
    const prior = await tx.returnRequest.findUnique({ where: { requestKey: input.key }, include: { items: true } });
    if (prior) return prior.orderId === order.id && prior.reason === input.reason && prior.comment === (input.comment ?? null) &&
      prior.items.length === input.items.length && input.items.every(item =>
        prior.items.some(previous => previous.orderItemId === item.itemId && previous.quantity === item.quantity)) ? prior : null;
    if (!canRequestReturn(order)) return null;
    const orderItems = await tx.orderItem.findMany({ where: { orderId: order.id, id: { in: input.items.map(item => item.itemId) } },
      select: { id: true, quantity: true } });
    if (orderItems.length !== input.items.length) return null;
    const claimed = await tx.returnItem.groupBy({ by: ["orderItemId"],
      where: { orderItemId: { in: orderItems.map(item => item.id) }, request: { status: { not: "REJECTED" } } },
      _sum: { quantity: true },
    });
    if (input.items.some(item => item.quantity + (claimed.find(entry => entry.orderItemId === item.itemId)?._sum.quantity ?? 0) >
      (orderItems.find(saved => saved.id === item.itemId)?.quantity ?? 0))) return null;
    return tx.returnRequest.create({ data: { orderId: order.id, reason: input.reason, comment: input.comment,
      requestKey: input.key,
      items: { create: input.items.map(item => ({ orderItemId: item.itemId, quantity: item.quantity })) },
      events: { create: { action: "REQUESTED", actorId: "customerId" in input.access ? input.access.customerId : null } },
    } });
  }, true);
}

const transitions = {
  APPROVE: ["REQUESTED", "APPROVED"],
  REJECT: ["REQUESTED", "REJECTED"],
  AWAIT_RETURN: ["APPROVED", "AWAITING_RETURN"],
  RECEIVE: ["AWAITING_RETURN", "RECEIVED"],
  COMPLETE_INSPECTION: ["RECEIVED", "INSPECTED"],
  RESOLVE: ["INSPECTED", "RESOLVED"],
} as const;

async function staffReturn(tx: Prisma.TransactionClient, returnId: string, actor: string, permission: Permission, guard: StaffGuard) {
  if (!await guard(tx)) return null;
  const request = await tx.returnRequest.findUnique({ where: { id: returnId } });
  if (!request || !await staffAllowed(tx, actor, permission) ||
      !await lockOrder(tx, request.orderId)) return null;
  return request;
}

export async function reviewReturn(input: { id: string; actor: string; stage: Stage; reason: string }, guard: StaffGuard) {
  if (!reviewStages.includes(input.stage) || input.reason.length < 3 || input.reason.length > 300) return false;
  return stockTransaction(async tx => {
    const request = await staffReturn(tx, input.id, input.actor, "returns.write", guard);
    const [from, to] = transitions[input.stage];
    if (!request || request.status !== from) return false;
    if (to === "INSPECTED" && await tx.returnItem.count({
      where: { returnId: request.id, OR: [{ received: null }, { disposition: null }, { disposition: "UNDER_REVIEW" }] },
    })) return false;
    if (to === "RESOLVED" && await tx.returnItem.count({
      where: { returnId: request.id, disposition: "RESELLABLE", received: { gt: 0 }, restock: null },
    })) return false;
    const publicResponse = ["APPROVE", "REJECT", "AWAIT_RETURN"].includes(input.stage) ? input.reason : undefined;
    await tx.returnRequest.update({ where: { id: request.id }, data: { status: to, response: publicResponse } });
    await tx.returnEvent.create({ data: { returnId: request.id, actorId: input.actor, action: to, reason: input.reason } });
    return true;
  });
}

export async function inspectReturnItem(input: { id: string; itemId: string; actor: string; received: number;
  disposition: typeof dispositions[number]; reason: string;
}, guard: StaffGuard) {
  if (!dispositions.includes(input.disposition) || !Number.isInteger(input.received) || input.received < 0 ||
      input.reason.length < 3 || input.reason.length > 300 || (input.disposition === "RESELLABLE" && input.received === 0)) return false;
  return stockTransaction(async tx => {
    const request = await staffReturn(tx, input.id, input.actor, "returns.write", guard);
    if (!request || request.status !== "RECEIVED") return false;
    const changed = await tx.returnItem.updateMany({ where: {
      id: input.itemId, returnId: request.id, quantity: { gte: input.received },
    }, data: { received: input.received, disposition: input.disposition } });
    if (!changed.count) return false;
    await tx.returnEvent.create({ data: { returnId: request.id, actorId: input.actor,
      action: `INSPECT_ITEM_${input.disposition}`, reason: input.reason } });
    return true;
  });
}

export async function restockReturnItem(input: { id: string; itemId: string; actor: string; reason: string }, guard: StaffGuard) {
  if (input.reason.length < 3 || input.reason.length > 300) return false;
  try {
    return await stockTransaction(async tx => {
      const request = await staffReturn(tx, input.id, input.actor, "returns.restock", guard);
      if (!request || request.status !== "INSPECTED") return false;
      const item = await tx.returnItem.findFirst({ where: {
        id: input.itemId, returnId: request.id, disposition: "RESELLABLE", restock: null,
      }, include: { orderItem: { select: { productId: true } } } });
      if (!item?.received || item.received > item.quantity) return false;
      const adjusted = await tx.$executeRaw`UPDATE products SET inventory_count = inventory_count + ${item.received}
        WHERE id = ${item.orderItem.productId} AND inventory_count >= 0 AND reserved_count >= 0
        AND inventory_count + reserved_count <= ${2147483647 - item.received}`;
      if (adjusted !== 1) return false;
      await recordInventory(tx, { productId: item.orderItem.productId, type: "RETURN", availableDelta: item.received,
        reservedDelta: 0, actorId: input.actor, reference: item.id, reason: input.reason });
      await tx.returnRestock.create({ data: { returnItemId: item.id, actorId: input.actor, quantity: item.received, reason: input.reason } });
      await tx.returnEvent.create({ data: { returnId: request.id, actorId: input.actor, action: "STOCK_RESTORED" } });
      return true;
    }, true);
  } catch {
    logger.warn("return_inventory_restoration_failed");
    return false;
  }
}

export async function visibleReturns(orderId: string) {
  return prisma.returnRequest.findMany({ where: { orderId }, take: 20, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, status: true, response: true, reason: true, createdAt: true, items: {
      select: { quantity: true, orderItem: { select: { product: { select: { title: true } } } } },
    } },
  });
}
