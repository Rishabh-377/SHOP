import { getCurrentCustomer } from "./auth";
import { hasGuestAccess } from "./order-access";
import { prisma } from "./prisma";
import { razorpayReference } from "./order-reference";

export async function accessibleRazorpayCheckout(reference: string) {
  if (!razorpayReference.test(reference)) return null;
  const customer = await getCurrentCustomer();
  const guest = await hasGuestAccess(reference);
  if (!customer && !guest) return null;
  return prisma.providerCheckout.findFirst({
    where: { attemptId: reference.slice(3), provider: "RAZORPAY", environment: "TEST",
      attempt: { OR: [...(customer ? [{ userId: customer.userId }] : []), ...(guest ? [{ userId: null }] : [])] } },
    select: { attemptId: true, providerOrderId: true, account: true, environment: true, observedPaymentState: true,
      attempt: { select: { status: true, reservationExpiresAt: true } } },
  });
}
