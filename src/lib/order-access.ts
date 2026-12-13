import { SignJWT } from "jose/jwt/sign";
import { jwtVerify } from "jose/jwt/verify";
import { cookies } from "next/headers";
import { getCurrentCustomer } from "./auth";
import { refundLedgerEvidence } from "./financial-evidence";
import { localCommercialDemo } from "./local-demo-mode";
import { prisma } from "./prisma";
import { sessionSecret } from "./session-secret";

const audience = "shop-guest-order";
const guestCookie = "shop_guest_order";
const guestLifetime = 7 * 24 * 60 * 60;
const paymentReference = /^pi_[A-Za-z0-9_]{1,120}$/;

export async function grantGuestOrderAccess(reference: string) {
  if (!paymentReference.test(reference)) throw new Error("Invalid payment reference");
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer("shop").setAudience(audience).setSubject(reference)
    .setIssuedAt().setExpirationTime(`${guestLifetime}s`).sign(sessionSecret);
  (await cookies()).set(guestCookie, token, {
    path: `/orders/${reference}`, httpOnly: true, sameSite: "lax",
    secure: process.env.NODE_ENV === "production", maxAge: guestLifetime,
  });
}

export async function hasGuestAccess(reference: string) {
  if (!paymentReference.test(reference)) return false;
  const token = (await cookies()).get(guestCookie)?.value;
  if (!token) return false;
  try {
    await jwtVerify(token, sessionSecret, {
      algorithms: ["HS256"], issuer: "shop", audience, subject: reference,
      requiredClaims: ["exp", "iat"], maxTokenAge: guestLifetime,
    });
    return true;
  } catch {
    return false;
  }
}

export async function findAccessibleOrder(reference: string) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(reference)) return null;
  const customer = await getCurrentCustomer();
  const guest = await hasGuestAccess(reference);
  if (!customer && !guest) return null;

  const order = await prisma.order.findFirst({
    where: {
      OR: [
        ...(customer ? [{
          userId: customer.userId,
          OR: [{ id: reference }, { orderNumber: reference }, { paymentIntentId: reference }],
        }] : []),
        ...(guest ? [{ userId: null, paymentIntentId: reference }] : []),
      ],
    },
    select: {
      id: true, orderNumber: true, createdAt: true, deliveredAt: true, fulfillmentStatus: true,
      paymentStatus: true, currency: true, taxAmount: true,
      financialDocuments: { orderBy: { issuedAt: "asc" }, select: { id: true, kind: true, number: true } },
      fulfillmentEvents: { orderBy: { createdAt: "desc" }, take: 20, select: { id: true, status: true, carrier: true, tracking: true, createdAt: true } },
      refunds: { where: { status: { in: ["SUCCEEDED", "PENDING"] } }, take: 20, orderBy: { createdAt: "desc" },
        select: { id: true, amount: true, currency: true, status: true, source: true } },
      subtotalAmount: true, discountAmount: true, shippingAmount: true, trackingNumber: true, trackingCarrier: true, totalAmount: true,
      items: { select: {
        id: true, quantity: true, priceAtPurchase: true,
        product: { select: { title: true, imageUrl: true } },
      } },
    },
  });
  if (!order?.refunds?.length) return order;
  const evidence = await refundLedgerEvidence(prisma, localCommercialDemo(), order.refunds.map(refund => refund.id));
  return { ...order, refunds: order.refunds.filter(refund => {
    const status = evidence.get(refund.id);
    return status === "VERIFIED_SETTLED" || status === "VERIFIED_COMMITMENT";
  }) };
}
