import type { CheckoutAttempt, Prisma } from "@/generated/prisma/client";
import type { CheckoutSnapshot } from "./checkout-pricing";
import { recordInventory } from "./inventory-movements";
import { PricingError } from "./checkout-pricing";

const byProductId = (a: { productId: string }, b: { productId: string }) =>
  a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0;

const holdStates = ["ACTIVE", "CANCELLATION_PENDING"];
export class StockUnavailable extends Error {}

export function reservationExpiry(now = Date.now()) {
  const configured = Number(process.env.STOCK_RESERVATION_MINUTES ?? 15);
  if (!Number.isInteger(configured) || configured < 1 || configured > 60) {
    throw new Error("STOCK_RESERVATION_MINUTES must be an integer from 1 to 60");
  }
  return new Date(now + configured * 60_000);
}

export async function reserveStock(tx: Prisma.TransactionClient, attemptId: string, expiresAt: Date, snapshot: CheckoutSnapshot) {
  for (const line of [...snapshot.lines].sort(byProductId)) {
    const result = await tx.product.updateMany({
      where: { id: line.productId, isActive: true, inventoryCount: { gte: line.quantity } },
      data: { inventoryCount: { decrement: line.quantity }, reservedCount: { increment: line.quantity } },
    });
    if (!result.count) throw new PricingError("Stock changed before it could be reserved. Review your cart.", 409);
    await recordInventory(tx, { productId: line.productId, type: "RESERVE", availableDelta: -line.quantity,
      reservedDelta: line.quantity, reference: attemptId, reason: "Checkout hold" });
  }
  await tx.stockReservation.createMany({
    data: snapshot.lines.map(({ productId, quantity }) => ({ attemptId, productId, quantity, expiresAt })),
  });
}

export async function captureStock(tx: Prisma.TransactionClient, attempt: CheckoutAttempt, snapshot: Pick<CheckoutSnapshot, "lines">, synthetic = false) {
  if (!attempt.reservationExpiresAt) {
    // In-flight Phase 5B checkouts have no reservation.
    for (const line of [...snapshot.lines].sort(byProductId)) {
      const result = await tx.product.updateMany({
        where: { id: line.productId, isActive: true, inventoryCount: { gte: line.quantity } },
        data: { inventoryCount: { decrement: line.quantity } },
      });
      if (!result.count) throw new StockUnavailable();
      await recordInventory(tx, { productId: line.productId, type: "CAPTURE", availableDelta: -line.quantity,
        reservedDelta: 0, reference: attempt.id, reason: "Legacy checkout capture" });
    }
    return;
  }

  const holds = await tx.stockReservation.findMany({ where: { attemptId: attempt.id, status: { in: holdStates } } });
  const quantities = new Map(holds.map(({ productId, quantity }) => [productId, quantity]));
  if (holds.length !== snapshot.lines.length) throw new StockUnavailable();
  for (const { productId, quantity } of [...snapshot.lines].sort(byProductId)) {
    if (quantities.get(productId) !== quantity) throw new StockUnavailable();
    const result = await tx.product.updateMany({
      where: { id: productId, reservedCount: { gte: quantity } },
      data: { reservedCount: { decrement: quantity } },
    });
    if (!result.count) throw new StockUnavailable();
    await recordInventory(tx, { productId, type: "CAPTURE", availableDelta: 0,
      reservedDelta: -quantity, reference: attempt.id, reason: synthetic ? "Synthetic demo capture" : "Verified payment capture" });
  }
  await tx.stockReservation.updateMany({
    where: { attemptId: attempt.id, status: { in: holdStates } },
    data: { status: "CAPTURED", capturedAt: new Date() },
  });
}

export async function releaseStock(tx: Prisma.TransactionClient, attemptId: string,
  releaseReason: "STRIPE_CANCELED" | "RAZORPAY_LOCAL_EXPIRY" = "STRIPE_CANCELED") {
  const holds = await tx.stockReservation.findMany({
    where: { attemptId, status: { in: holdStates } },
  });
  for (const { productId, quantity } of holds.sort(byProductId)) {
    const result = await tx.product.updateMany({
      where: { id: productId, reservedCount: { gte: quantity } },
      data: { reservedCount: { decrement: quantity }, inventoryCount: { increment: quantity } },
    });
    if (!result.count) throw new Error("Reservation counters are inconsistent");
    await recordInventory(tx, { productId, type: "RELEASE", availableDelta: quantity,
      reservedDelta: -quantity, reference: attemptId, reason: releaseReason === "STRIPE_CANCELED" ? "Verified payment cancellation" : "Razorpay local hold expiry" });
  }
  await tx.stockReservation.updateMany({
    where: { attemptId, status: { in: holdStates } },
    data: { status: "RELEASED", releasedAt: new Date(), releaseReason },
  });
}
