import { createHmac } from "node:crypto";
import { z } from "zod";
import { indianAddress } from "./indian-address";
import { checkoutCart, priceCheckout, PricingError } from "./checkout-pricing";
import { localIndiaDemo } from "./local-demo-mode";
import { sessionSecret } from "./session-secret";
import { captureStock, reservationExpiry, reserveStock } from "./stock-reservations";
import { stockTransaction } from "./stock-transaction";

export const demoOrderInput = checkoutCart.omit({ destination: true }).extend({
  addressId: z.string().regex(/^[\w-]{1,128}$/),
  quoteHash: z.string().regex(/^[a-f0-9]{64}$/),
  requestId: z.uuid(),
});

export async function completeIndiaDemoOrder(input: z.output<typeof demoOrderInput>, userId: string) {
  if (!localIndiaDemo()) throw new PricingError("Demo checkout is unavailable.", 404);
  const reference = createHmac("sha256", sessionSecret).update(`shop-india-demo:${userId}:${input.requestId}`).digest("hex");
  const orderNumber = `DEMO-IN-${reference}`;
  return stockTransaction(async tx => {
    const customer = await tx.user.findFirst({ where: { id: userId, role: "CUSTOMER" }, select: { email: true } });
    if (!customer || !customer.email.endsWith("@example.test")) throw new PricingError("A synthetic demo account is required.", 403);
    const existing = await tx.order.findUnique({ where: { orderNumber }, select: { id: true, userId: true } });
    if (existing?.userId === userId) return existing.id;
    const saved = await tx.address.findFirst({ where: { id: input.addressId, userId, country: "IN" } });
    const address = indianAddress.safeParse(saved && { ...saved, landmark: saved.landmark ?? "" });
    if (!address.success) throw new PricingError("Select a valid saved Indian address.", 422);
    const { country, state, postalCode } = address.data;
    const { snapshot, quoteHash, coupon } = await priceCheckout(tx, { ...input, destination: { country, state, postalCode } });
    if (snapshot.currency !== "inr" || quoteHash !== input.quoteHash || snapshot.total < 1) {
      throw new PricingError("Review the updated cart and destination before placing a demo order.", 409);
    }
    const expires = reservationExpiry();
    const captured = await tx.checkoutAttempt.create({ data: {
      id: reference, userId, quoteHash, currency: "inr", totalAmount: snapshot.total, couponId: snapshot.couponId,
      snapshot: JSON.stringify(snapshot), status: "PAID", reservationExpiresAt: expires,
    } });
    await reserveStock(tx, reference, expires, snapshot);
    if (coupon && !(await tx.coupon.updateMany({ where: { id: coupon.id, currentUses: coupon.currentUses, isActive: true },
      data: { currentUses: { increment: 1 } } })).count) throw new PricingError("Coupon availability changed.", 409);
    await captureStock(tx, captured, snapshot, true);
    const order = await tx.order.create({ data: {
      orderNumber, userId, customerEmail: customer.email, customerName: address.data.name, customerPhone: address.data.phone,
      shippingAddress: address.data.street, shippingCity: address.data.city, shippingState: state,
      shippingPostal: postalCode, shippingCountry: country, paymentStatus: "PAID", currency: "inr",
      totalAmount: snapshot.total, subtotalAmount: snapshot.subtotal, discountAmount: snapshot.discount,
      shippingAmount: snapshot.shipping, taxAmount: snapshot.tax, couponId: snapshot.couponId,
      financialSnapshot: JSON.stringify({ ...snapshot, synthetic: true, shippingAddress: address.data, billingAddress: address.data }),
      internalNotes: "Synthetic order. No payment collected.",
      items: { create: snapshot.lines.map(({ productId, quantity, priceInCents }) => ({
        productId, quantity, priceAtPurchase: priceInCents,
      })) },
    } });
    return order.id;
  }, true);
}
