import { createHash } from "node:crypto";
import { z } from "zod";
import { prisma } from "./prisma";
import { razorpayOrderId, razorpayPaymentId, razorpayRefundId, type RazorpayConfig } from "./razorpay";

const payment = z.object({ entity: z.object({ id: razorpayPaymentId, order_id: razorpayOrderId }) });
const order = z.object({ entity: z.object({ id: razorpayOrderId }) });
const refund = z.object({ entity: z.object({ id: razorpayRefundId }) });
const payload = z.discriminatedUnion("event", [
  z.object({ event: z.enum(["payment.authorized", "payment.captured", "payment.failed"]), payload: z.object({ payment }) }),
  z.object({ event: z.literal("order.paid"), payload: z.object({ order }) }),
  z.object({ event: z.enum(["refund.created", "refund.processed", "refund.failed"]), payload: z.object({ refund }) }),
]);

export async function storeRazorpayWebhook(raw: Buffer, eventId: string, config: RazorpayConfig) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(eventId)) return 400;
  let decoded: unknown;
  try { decoded = JSON.parse(raw.toString("utf8")); } catch { return 400; }
  const envelope = z.object({ account_id: z.string(), event: z.string() }).safeParse(decoded);
  if (!envelope.success || envelope.data.account_id !== config.account) return 400;
  if (!["payment.authorized", "payment.captured", "payment.failed", "order.paid", "refund.created", "refund.processed", "refund.failed"]
    .includes(envelope.data.event)) return 204;

  const event = payload.safeParse(decoded);
  if (!event.success) return 400;
  const entities = event.data.payload;
  const reference = "payment" in entities ? entities.payment.entity.id :
    "order" in entities ? entities.order.entity.id : entities.refund.entity.id;
  const providerOrderId = "payment" in entities ? entities.payment.entity.order_id :
    "order" in entities ? entities.order.entity.id : null;
  const id = createHash("sha256").update(JSON.stringify([config.environment, config.account, eventId])).digest("hex");
  const digest = createHash("sha256").update(raw).digest("hex");
  const stored = await prisma.providerWebhookEvent.upsert({
    where: { id }, update: {}, create: { id, environment: config.environment, account: config.account,
      kind: event.data.event, reference, providerOrderId, digest },
  });
  return stored.digest === digest ? 202 : 409;
}
