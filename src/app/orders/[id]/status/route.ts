import { NextResponse } from "next/server";
import { getCurrentCustomer } from "@/lib/auth";
import { hasGuestAccess } from "@/lib/order-access";
import { prisma } from "@/lib/prisma";

const headers = { "Cache-Control": "private, no-store" };
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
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
