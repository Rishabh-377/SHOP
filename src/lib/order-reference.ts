export const razorpayReference = /^rz_[a-f0-9]{64}$/;
export const paymentReference = /^(?:pi_[A-Za-z0-9_]{1,120}|rz_[a-f0-9]{64})$/;

export function guestOrderScope(reference: string) {
  return razorpayReference.test(reference)
    ? { userId: null, orderNumber: reference, providerCheckout: { provider: "RAZORPAY", environment: "TEST", state: "CAPTURED" } }
    : { userId: null, paymentIntentId: reference };
}
