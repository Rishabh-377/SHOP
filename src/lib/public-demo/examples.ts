import { z } from "zod";
const label = z.string().min(1).max(80);
const amount = z.number().int().nonnegative().max(100000000);
export const demoExamplesSchema = z.object({
  notice: z.string().min(1).max(160),
  customers: z.array(z.object({ label }).strict()).max(20),
  orders: z.array(z.object({ reference: label, customer: label, amount, currency: z.literal("inr"), fulfillment: label }).strict()).max(20),
  refunds: z.array(z.object({ reference: label, order: label, amount, currency: z.literal("inr"), status: z.literal("ILLUSTRATIVE") }).strict()).max(20),
}).strict();
export type DemoExamples = z.infer<typeof demoExamplesSchema>;
