import { createHash, createHmac } from "node:crypto";
import { z } from "zod";
import type { Prisma, ProviderCheckout } from "@/generated/prisma/client";
import { checkoutCart, priceCheckout, PricingError, publicCheckoutQuote, type CheckoutSnapshot } from "./checkout-pricing";
import { indianAddress } from "./indian-address";
import { prisma } from "./prisma";
import { razorpayAmounts, providerOrder, providerPayment, type RazorpayClient, type RazorpayConfig } from "./razorpay";
import { sessionSecret } from "./session-secret";
import { captureStock, reservationExpiry, reserveStock, StockUnavailable } from "./stock-reservations";
import { stockTransaction } from "./stock-transaction";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
export const razorpayInput = checkoutCart.omit({ destination: true }).extend({
  attemptId: z.uuid(), quoteHash: z.string().regex(/^[a-f0-9]{64}$/),
  address: indianAddress, email: z.email().trim().max(254),
});
const contactSchema = z.object({ address: indianAddress, email: z.email() });
type ProviderOrder = z.output<typeof providerOrder>;
type ProviderPayment = z.output<typeof providerPayment>;
type Checkout = z.output<typeof razorpayInput>;

export function sameProvider(config: RazorpayConfig, entry: Pick<ProviderCheckout, "account" | "environment">) {
  return config.account === entry.account && config.environment === entry.environment;
}

export async function providerIssue(tx: Pick<Prisma.TransactionClient, "providerPaymentIssue">, config: RazorpayConfig,
  reason: string, reference: string, evidence?: { attemptId?: string; providerOrderId?: string; amount?: number; currency?: string }) {
  const key = hash(JSON.stringify([config.environment, config.account, reason, reference]));
  await tx.providerPaymentIssue.upsert({ where: { key }, update: {}, create: {
    key, account: config.account, environment: config.environment, reason, providerReference: reference, ...evidence,
  } });
}

export function matchesOrder(order: ProviderOrder, entry: ProviderCheckout, total: number) {
  return order.currency === "INR" && order.amount === total && order.receipt === entry.receipt &&
    !Array.isArray(order.notes) && order.notes.shop_checkout === entry.attemptId &&
    (!entry.providerOrderId || order.id === entry.providerOrderId);
}

export async function prepareRazorpay(input: Checkout, userId: string | null, config: RazorpayConfig, client: RazorpayClient) {
  if (process.env.SHOP_ENV === "public-demo" || process.env.SHOP_PUBLIC_DEMO === "1") throw new Error("Payments are disabled.");
  const id = createHmac("sha256", sessionSecret).update("shop-razorpay:").update(input.attemptId).digest("hex");
  const contactSnapshot = JSON.stringify({ address: input.address, email: input.email.toLowerCase() });
  const prepared = await stockTransaction(async tx => {
    const prior = await tx.providerCheckout.findUnique({ where: { attemptId: id }, include: { attempt: true } });
    if (prior) {
      if (!sameProvider(config, prior) || prior.attempt.userId !== userId ||
          prior.attempt.quoteHash !== input.quoteHash || prior.contactSnapshot !== contactSnapshot) {
        throw new PricingError("Checkout details changed. Review your cart and destination.", 409);
      }
      return { entry: prior, attempt: prior.attempt };
    }
    const { country, state, postalCode } = input.address;
    const quote = await priceCheckout(tx, { ...input, destination: { country, state, postalCode } });
    if (quote.quoteHash !== input.quoteHash) return { revised: publicCheckoutQuote(quote) };
    const { snapshot, coupon } = quote;
    if (snapshot.currency !== "inr" || snapshot.total < razorpayAmounts.minimum || snapshot.total > razorpayAmounts.maximum) {
      throw new PricingError("This cart is outside the supported INR payment range.", 422);
    }
    const expiresAt = reservationExpiry();
    const snapshotJson = JSON.stringify(snapshot);
    const attempt = await tx.checkoutAttempt.create({ data: {
      id, userId, quoteHash: quote.quoteHash, currency: "inr", totalAmount: snapshot.total, snapshot: snapshotJson,
      couponId: snapshot.couponId, reservationExpiresAt: expiresAt,
    } });
    await reserveStock(tx, id, expiresAt, snapshot);
    if (coupon && !(await tx.coupon.updateMany({
      where: { id: coupon.id, currentUses: coupon.currentUses, isActive: true, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
      data: { currentUses: { increment: 1 } },
    })).count) throw new PricingError("Coupon availability changed.", 409);
    const entry = await tx.providerCheckout.create({ data: {
      attemptId: id, provider: "RAZORPAY", account: config.account, environment: config.environment,
      receipt: `shop-${id.slice(0, 35)}`, snapshotDigest: hash(snapshotJson), contactSnapshot,
    } });
    return { entry, attempt };
  }, true);

  if (!prepared.entry) return prepared;
  let entry = prepared.entry;
  const reference = `rz_${entry.attemptId}`;
  if (prepared.attempt.status !== "OPEN" || !prepared.attempt.reservationExpiresAt ||
      prepared.attempt.reservationExpiresAt <= new Date() || entry.state === "REVIEW") return { reference, pending: true };
  if (entry.state === "READY") {
    const claim = await prisma.providerCheckout.updateMany({
      where: { attemptId: id, state: "READY", attempt: { status: "OPEN", reservationExpiresAt: { gt: new Date() } } },
      data: { state: "CREATING" },
    });
    if (!claim.count) return { reference, pending: true };
    try {
      const order = await client.createOrder(prepared.attempt.totalAmount, entry.receipt, id);
      if (!matchesOrder(order, entry, prepared.attempt.totalAmount)) throw new Error("Unexpected provider order.");
      // Retain the association even when the local hold expired while the request was outstanding.
      entry = await stockTransaction(async tx => {
        await tx.providerCheckout.updateMany({
          where: { attemptId: id, state: "CREATING", providerOrderId: null }, data: { providerOrderId: order.id, state: "LINKED" },
        });
        await tx.providerCheckout.updateMany({
          where: { attemptId: id, state: "EXPIRED", providerOrderId: null }, data: { providerOrderId: order.id },
        });
        return tx.providerCheckout.findUniqueOrThrow({ where: { attemptId: id } });
      }, true);
      if (entry.providerOrderId !== order.id) {
        await providerIssue(prisma, config, "ORDER_ASSOCIATION_CONFLICT", order.id, { attemptId: id, providerOrderId: order.id });
        return { reference, pending: true };
      }
    } catch {
      await providerIssue(prisma, config, "ORDER_CREATION_UNCONFIRMED", id, { attemptId: id });
      return { reference, pending: true };
    }
  }
  if (entry.state !== "LINKED" || !entry.providerOrderId || prepared.attempt.reservationExpiresAt <= new Date()) {
    return { reference, pending: true };
  }
  return { reference, orderId: entry.providerOrderId, keyId: config.keyId, total: prepared.attempt.totalAmount };
}

export async function reconcileRazorpayPayment(config: RazorpayConfig, order: ProviderOrder, payment: ProviderPayment,
  guard?: (tx: Prisma.TransactionClient) => Promise<boolean>) {
  if (process.env.SHOP_ENV === "public-demo" || process.env.SHOP_PUBLIC_DEMO === "1") throw new Error("Payments are disabled.");
  if (payment.order_id !== order.id) return "UNKNOWN";
  if (!payment.captured || !["captured", "refunded"].includes(payment.status)) {
    if (!payment.captured && ["authorized", "failed"].includes(payment.status) && payment.currency === "INR" &&
        order.currency === "INR" && payment.amount === order.amount && !Array.isArray(order.notes)) {
      await stockTransaction(async tx => {
        if (guard && !await guard(tx)) return;
        const entry = await tx.providerCheckout.findUnique({ where: { providerOrderId: order.id }, include: { attempt: true } });
        if (entry && sameProvider(config, entry) && matchesOrder(order, entry, entry.attempt.totalAmount)) {
          await tx.providerCheckout.updateMany({
            where: { attemptId: entry.attemptId, state: "LINKED", attempt: { status: "OPEN" },
              ...(payment.status === "failed" ? { OR: [{ observedPaymentState: null }, { observedPaymentState: "FAILED" }] } : {}) },
            data: { observedPaymentState: payment.status === "authorized" ? "AUTHORIZED" : "FAILED" },
          });
        }
      }, true);
    }
    return "OPEN";
  }
  if (payment.status === "captured" && order.currency === "INR" && payment.currency === "INR" &&
      order.amount === payment.amount && order.status !== "paid") throw new Error("Provider capture is not yet consistent.");
  const recorded = await stockTransaction(async tx => {
    if (guard && !await guard(tx)) return "UNKNOWN";
    const providerNotes = !Array.isArray(order.notes) ? order.notes.shop_checkout : undefined;
    let entry = await tx.providerCheckout.findUnique({ where: { providerOrderId: order.id }, include: { attempt: true } });
    if (!entry && providerNotes && /^[a-f0-9]{64}$/.test(providerNotes)) {
      entry = await tx.providerCheckout.findUnique({ where: { attemptId: providerNotes }, include: { attempt: true } });
    }
    const issue = async (reason: string) => {
      await providerIssue(tx, config, reason, payment.id, { attemptId: entry?.attemptId, providerOrderId: order.id,
        amount: payment.amount, currency: payment.currency });
      return "RECONCILE" as const;
    };
    if (!entry || entry.provider !== "RAZORPAY" || !sameProvider(config, entry) || entry.state === "READY" ||
        !matchesOrder(order, entry, entry.attempt.totalAmount) || entry.attempt.paymentIntentId || entry.attempt.currency !== "inr") {
      return issue("CAPTURE_ASSOCIATION_MISMATCH");
    }
    if (entry.providerPaymentId === payment.id && entry.orderId) {
      return payment.currency === "INR" && payment.amount === entry.capturedAmount && order.amount_paid === payment.amount &&
        order.amount_due === 0 && order.status === "paid" ? "PAID" : issue("CAPTURE_EVIDENCE_CHANGED");
    }
    if (entry.providerPaymentId || entry.orderId) return issue("EXTRA_CAPTURE");
    if (payment.currency !== "INR" || payment.amount !== entry.attempt.totalAmount || order.status !== "paid" ||
        order.amount_paid !== payment.amount || order.amount_due !== 0 || payment.amount_refunded > 0 || payment.status !== "captured") {
      return issue("CAPTURE_AMOUNT_OR_STATE_MISMATCH");
    }
    const { attempt } = entry;
    if (!attempt.reservationExpiresAt || attempt.reservationExpiresAt <= new Date() || attempt.status !== "OPEN") {
      return issue("CAPTURE_AFTER_LOCAL_EXPIRY");
    }
    if (hash(attempt.snapshot) !== entry.snapshotDigest) return issue("CHECKOUT_SNAPSHOT_CHANGED");
    const snapshot = JSON.parse(attempt.snapshot) as CheckoutSnapshot;
    const contact = contactSchema.safeParse(JSON.parse(entry.contactSnapshot));
    if (!contact.success || snapshot.currency !== "inr" || snapshot.total !== payment.amount || !snapshot.domestic ||
        snapshot.domestic.destination.state !== contact.data.address.state ||
        snapshot.domestic.destination.postalCode !== contact.data.address.postalCode) return issue("CHECKOUT_SNAPSHOT_MISMATCH");
    const owned = attempt.userId ? await tx.user.findFirst({ where: { id: attempt.userId, role: "CUSTOMER" }, select: { id: true } }) : null;
    if (attempt.userId && !owned) return issue("CAPTURE_CUSTOMER_UNAVAILABLE");
    const locked = await tx.checkoutAttempt.updateMany({
      where: { id: attempt.id, status: "OPEN", reservationExpiresAt: { gt: new Date() } }, data: { status: "PAID" },
    });
    if (!locked.count) return issue("RESERVATION_NO_LONGER_ACTIVE");
    await captureStock(tx, attempt, snapshot);
    const { address, email } = contact.data;
    const coupon = attempt.couponId && await tx.coupon.findUnique({ where: { id: attempt.couponId }, select: { id: true } });
    const saved = await tx.order.create({ data: {
      orderNumber: `rz_${entry.attemptId}`, userId: owned?.id, customerEmail: email, customerName: address.name, customerPhone: address.phone,
      shippingAddress: address.street, shippingCity: address.city, shippingState: address.state,
      shippingPostal: address.postalCode, shippingCountry: "IN", currency: "inr", paymentStatus: "PAID",
      subtotalAmount: snapshot.subtotal, discountAmount: snapshot.discount, shippingAmount: snapshot.shipping,
      taxAmount: snapshot.tax, totalAmount: snapshot.total, couponId: coupon ? coupon.id : null,
      financialSnapshot: JSON.stringify({ ...snapshot, provider: "RAZORPAY", environment: config.environment,
        shippingAddress: address, billingAddress: address }),
      items: { create: snapshot.lines.map(({ productId, quantity, priceInCents }) => ({ productId, quantity, priceAtPurchase: priceInCents })) },
    } });
    await tx.providerCheckout.update({ where: { attemptId: entry.attemptId }, data: {
      state: "CAPTURED", observedPaymentState: "CAPTURED", providerOrderId: order.id, providerPaymentId: payment.id, capturedAmount: payment.amount, orderId: saved.id,
    } });
    await tx.auditLog.create({ data: { action: "RAZORPAY_TEST_CAPTURE_RECORDED", targetId: saved.id } });
    await tx.providerPaymentIssue.updateMany({ where: { account: config.account, environment: config.environment,
      attemptId: entry.attemptId, resolvedAt: null, OR: [
        { reason: "ORDER_CREATION_UNCONFIRMED" }, { reason: "STOCK_CAPTURE_FAILED", providerReference: payment.id },
      ] }, data: { resolvedAt: new Date(), resolutionReason: "Verified capture and recorded inventory and order",
        resolutionEvidence: JSON.stringify({ orderId: order.id, paymentId: payment.id, localOrderId: saved.id,
          amount: payment.amount, currency: payment.currency }) } });
    return "PAID";
  }, true).catch(async error => {
    if (!(error instanceof StockUnavailable)) throw error;
    const entry = await prisma.providerCheckout.findUnique({ where: { providerOrderId: order.id }, select: { attemptId: true } });
    await providerIssue(prisma, config, "STOCK_CAPTURE_FAILED", payment.id, { attemptId: entry?.attemptId,
      providerOrderId: order.id, amount: payment.amount, currency: payment.currency });
    return "RECONCILE";
  });
  return recorded;
}
