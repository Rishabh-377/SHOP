import { issueDispatchDocument } from "./indian-documents";
import type { StaffGuard } from "./staff-security";
import { staffAllowed } from "./staff-permissions";
import { FulfillmentStatus } from "@/types/enums";
import { logger } from "./logger";
import { hasUnresolvedRefundException, lockOrder, paymentEvidence } from "./refunds";
import { stockTransaction } from "./stock-transaction";

export const carriers = ["USPS", "UPS", "FedEx", "DHL", "India Post", "Other"] as const;
const next: Record<string, FulfillmentStatus> = {
  UNFULFILLED: "PROCESSING", PROCESSING: "READY_TO_SHIP", READY_TO_SHIP: "SHIPPED", SHIPPED: "DELIVERED",
};
const canCancelBeforeShipment = ["UNFULFILLED", "PROCESSING", "READY_TO_SHIP"];

export function fulfillmentOptions(order: { fulfillmentStatus: string; paymentStatus: string }) {
  const option = next[order.fulfillmentStatus];
  if (order.paymentStatus === "PAID" && option) return [option, ...(canCancelBeforeShipment.includes(order.fulfillmentStatus) ? ["CANCELLED" as const] : [])];
  if (canCancelBeforeShipment.includes(order.fulfillmentStatus) &&
      ["FAILED", "REFUNDED"].includes(order.paymentStatus)) return ["CANCELLED" as const];
  return [];
}

export async function recordFulfillment(input: { orderId: string; actor: string; status: FulfillmentStatus;
  carrier?: string; tracking?: string; note?: string;
}, guard: StaffGuard) {
  if (!Object.values(FulfillmentStatus).includes(input.status) || (input.note?.length ?? 0) > 500) return false;
  if (input.status === "SHIPPED" && (!carriers.some(value => value === input.carrier) ||
      !/^[A-Za-z0-9][A-Za-z0-9 -]{2,79}$/.test(input.tracking ?? ""))) return false;
  const updated = await stockTransaction(async tx => {
    if (!await guard(tx) || !await staffAllowed(tx, input.actor, "fulfillment.write") ||
        !await lockOrder(tx, input.orderId)) return false;
    const order = await tx.order.findUniqueOrThrow({ where: { id: input.orderId } });
    if (order.fulfillmentStatus === input.status) return input.status !== "SHIPPED" ||
      (order.trackingNumber === input.tracking && order.trackingCarrier === input.carrier);
    if (!fulfillmentOptions(order).includes(input.status)) return false;
    const refunds = await tx.refund.aggregate({ where: { orderId: order.id, status: "SUCCEEDED", ...(order.currency ? { currency: order.currency } : {}) }, _sum: { amount: true } });
    const fullyRefunded = Boolean(order.currency) && order.totalAmount > 0 && (refunds._sum.amount ?? 0) === order.totalAmount;
    if (input.status === "CANCELLED") {
      if (!["FAILED", "REFUNDED"].includes(order.paymentStatus) && !fullyRefunded) return false;
    } else if (input.status !== "DELIVERED") {
      if (fullyRefunded || !await paymentEvidence(tx, order) ||
          await hasUnresolvedRefundException(tx, order.id)) return false;
      if (await tx.refund.findFirst({ where: { orderId: order.id, status: { in: ["REQUESTED", "PENDING"] } },
        select: { id: true } })) return false;
    }
    const isShipment = input.status === "SHIPPED";
    if (isShipment && order.currency === "inr" && !await issueDispatchDocument(tx, order, input.actor)) return false;
    await tx.order.update({ where: { id: order.id }, data: {
      fulfillmentStatus: input.status,
      ...(isShipment ? { trackingCarrier: input.carrier, trackingNumber: input.tracking } : {}),
      ...(input.status === "DELIVERED" ? { deliveredAt: new Date() } : {}),
    } });
    await tx.fulfillmentEvent.create({ data: { orderId: order.id, actorId: input.actor, previous: order.fulfillmentStatus,
      status: input.status, ...(isShipment ? { carrier: input.carrier, tracking: input.tracking } : {}), privateNote: input.note || null } });
    await tx.auditLog.create({ data: { userId: input.actor, action: "ORDER_FULFILLMENT_UPDATED", targetId: order.id } });
    return true;
  });
  if (!updated) logger.warn("fulfillment_transition_rejected", { status: input.status });
  return updated;
}
