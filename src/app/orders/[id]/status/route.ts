import { NextResponse } from "next/server";
import { getCurrentCustomer } from "@/lib/auth";
import { hasGuestAccess } from "@/lib/order-access";
import { prisma } from "@/lib/prisma";
import { accessibleRazorpayCheckout } from "@/lib/razorpay-access";

const headers = { "Cache-Control": "private, no-store" };
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (id.startsWith("rz_")) {
    const entry = await accessibleRazorpayCheckout(id);
    if (!entry) return NextResponse.json({}, { status: 404, headers });
    const issue = entry.attempt.status === "OPEN" && await prisma.providerPaymentIssue.findFirst({ where: {
      attemptId: entry.attemptId, account: entry.account, environment: entry.environment, resolvedAt: null,
    }, select: { key: true } });
    const status = entry.attempt.status === "PAID" ? "PAID" :
      issue || entry.attempt.status !== "OPEN" || !entry.attempt.reservationExpiresAt ||
      entry.attempt.reservationExpiresAt <= new Date() ? "RECONCILE" :
      entry.observedPaymentState === "FAILED" ? "FAILED" : "OPEN";
    return NextResponse.json({ status }, { headers });
  }
  if (!/^pi_[A-Za-z0-9_]{1,120}$/.test(id)) return NextResponse.json({}, { status: 404, headers });
  const customer = await getCurrentCustomer();
  const guest = await hasGuestAccess(id);
  if (!customer && !guest) return NextResponse.json({}, { status: 404, headers });

  const attempt = await prisma.checkoutAttempt.findFirst({
    where: {
      paymentIntentId: id,
      OR: [...(customer ? [{ userId: customer.userId }] : []), ...(guest ? [{ userId: null }] : [])],
    },
    select: { status: true, failedAt: true, reservationExpiresAt: true },
  });
  if (!attempt) return NextResponse.json({}, { status: 404, headers });
  const expired = attempt.status === "OPEN" && attempt.reservationExpiresAt && attempt.reservationExpiresAt <= new Date();
  const status = expired ? "EXPIRY_PENDING" : attempt.status === "OPEN" && attempt.failedAt ? "FAILED" : attempt.status;
  return NextResponse.json({ status }, { headers });
}
