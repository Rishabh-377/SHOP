import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const endpoint = "https://api.razorpay.com/v1";
// Conservative SHOP sandbox ceiling until the merchant account and method limits are verified.
export const razorpayRefundMinimum = 100;
export const razorpayAmounts = { minimum: 100, maximum: 50_000_000 };
const id = (prefix: string) => z.string().regex(new RegExp(`^${prefix}_[A-Za-z0-9]{1,64}$`));
export const razorpayOrderId = id("order");
export const razorpayPaymentId = id("pay");
export const razorpayRefundId = id("rfnd");
const amount = z.number().int().min(0).max(2_147_483_647);
export const providerOrder = z.object({
  id: razorpayOrderId, amount, amount_paid: amount, amount_due: amount, currency: z.string().length(3),
  receipt: z.string().max(40).nullable(), status: z.enum(["created", "attempted", "paid"]),
  notes: z.union([z.object({ shop_checkout: z.string().optional() }), z.array(z.never()).length(0)]),
});
export const providerPayment = z.object({
  id: razorpayPaymentId, order_id: razorpayOrderId, amount, currency: z.string().length(3),
  status: z.enum(["created", "authorized", "captured", "refunded", "failed"]), captured: z.boolean(),
  amount_refunded: amount,
});
export const providerRefund = z.object({
  id: razorpayRefundId, payment_id: razorpayPaymentId, amount, currency: z.string().length(3),
  status: z.enum(["pending", "processed", "failed"]), receipt: z.string().max(64).nullable(),
  notes: z.union([z.object({ shop_refund: z.string().optional() }), z.array(z.never()).length(0)]),
});

export function razorpayConfig() {
  const { SHOP_ENV, SHOP_ENABLE_RAZORPAY_TEST_PAYMENTS, SHOP_DISABLE_PAYMENTS, NEXT_PUBLIC_APP_URL,
    RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET, RAZORPAY_ACCOUNT_ID,
    SHOP_RAZORPAY_AUTO_CAPTURE } = process.env;
  if (SHOP_ENV !== "razorpay-sandbox" || !/^http:\/\/127\.0\.0\.1:\d+$/.test(NEXT_PUBLIC_APP_URL ?? "") ||
      SHOP_ENABLE_RAZORPAY_TEST_PAYMENTS !== "1" || SHOP_DISABLE_PAYMENTS === "1" ||
      process.env.VERCEL_ENV || SHOP_RAZORPAY_AUTO_CAPTURE !== "1" ||
      !/^file:\/(?:[^/]+\/)*shop-razorpay-[A-Za-z0-9]+\/prisma\/india-demo\.db$/.test(process.env.DATABASE_URL ?? "") ||
      !RAZORPAY_KEY_ID || !/^rzp_test_[A-Za-z0-9]{6,64}$/.test(RAZORPAY_KEY_ID) ||
      !RAZORPAY_KEY_SECRET || !/^[A-Za-z0-9]{12,128}$/.test(RAZORPAY_KEY_SECRET) ||
      !RAZORPAY_WEBHOOK_SECRET || !/^[!-~]{20,128}$/.test(RAZORPAY_WEBHOOK_SECRET) ||
      RAZORPAY_WEBHOOK_SECRET === RAZORPAY_KEY_SECRET ||
      !RAZORPAY_ACCOUNT_ID || !/^acc_[A-Za-z0-9]{1,64}$/.test(RAZORPAY_ACCOUNT_ID)) return null;
  return { keyId: RAZORPAY_KEY_ID, keySecret: RAZORPAY_KEY_SECRET, webhookSecret: RAZORPAY_WEBHOOK_SECRET,
    account: RAZORPAY_ACCOUNT_ID, environment: "TEST" as const, origin: NEXT_PUBLIC_APP_URL! };
}
export type RazorpayConfig = NonNullable<ReturnType<typeof razorpayConfig>>;

export function validRazorpaySignature(secret: string, message: string | Uint8Array, actual: unknown) {
  if (typeof actual !== "string" || !/^[a-fA-F0-9]{64}$/.test(actual)) return false;
  const expected = createHmac("sha256", secret).update(message).digest();
  return timingSafeEqual(expected, Buffer.from(actual, "hex"));
}

export function razorpayClient(config: RazorpayConfig) {
  if (process.env.SHOP_ENV === "public-demo" || process.env.SHOP_PUBLIC_DEMO === "1")
    throw new Error("Payments are disabled in the public demo.");
  async function call<T>(path: string, schema: z.ZodType<T>, operation?: { body: object; key?: string }): Promise<T> {
    const response = await fetch(endpoint + path, {
      method: operation ? "POST" : "GET", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(6000),
      headers: {
        Authorization: "Basic " + Buffer.from(`${config.keyId}:${config.keySecret}`).toString("base64"),
        ...(operation ? { "Content-Type": "application/json" } : {}),
        ...(operation?.key ? { "X-Refund-Idempotency": operation.key } : {}),
      },
      body: operation && JSON.stringify(operation.body),
    });
    if (!response.ok) throw new Error("Razorpay request was not confirmed.");
    const result = schema.safeParse(await response.json());
    if (!result.success) throw new Error("Razorpay returned an unsupported response.");
    return result.data;
  }
  const payments = z.object({ items: z.array(providerPayment).max(100) });
  const refunds = z.object({ items: z.array(providerRefund).max(100) });
  return {
    createOrder: (amount: number, receipt: string, reference: string) => call("/orders", providerOrder, {
      body: { amount, currency: "INR", receipt, partial_payment: false, notes: { shop_checkout: reference } },
    }),
    order: (value: string) => call(`/orders/${razorpayOrderId.parse(value)}`, providerOrder),
    payment: (value: string) => call(`/payments/${razorpayPaymentId.parse(value)}`, providerPayment),
    payments: (value: string) => call(`/orders/${razorpayOrderId.parse(value)}/payments`, payments),
    refund: (value: string) => call(`/refunds/${razorpayRefundId.parse(value)}`, providerRefund),
    refunds: (value: string) => call(`/payments/${razorpayPaymentId.parse(value)}/refunds?count=100`, refunds),
    createRefund: (payment: string, amount: number, key: string, reference: string) =>
      call(`/payments/${razorpayPaymentId.parse(payment)}/refund`, providerRefund, {
        key, body: { amount, speed: "normal", receipt: key.slice(0, 40), notes: { shop_refund: reference } },
      }),
  };
}
export type RazorpayClient = ReturnType<typeof razorpayClient>;

export async function limitedBody(request: Request, max = 16_384) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Body required.");
  const chunks: Buffer[] = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > max) throw new Error("Request is too large.");
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, length);
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
