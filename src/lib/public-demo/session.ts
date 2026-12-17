import { createHash, randomUUID } from "node:crypto";
import { EncryptJWT, jwtDecrypt } from "jose";
import { z } from "zod";
import { cookies } from "next/headers";

export const demoCookie = "shop-public-demo";
export const demoBrandSchema = z.object({
  name: z.string().trim().min(2).max(40).regex(/^[\p{L}\p{N} .&'-]+$/u),
  tagline: z.string().trim().min(2).max(80).regex(/^[\p{L}\p{N} .,!?&'-]+$/u),
  palette: z.enum(["original", "sage", "sand"]),
}).strict();
const lineSchema = z.object({ title: z.string().max(120), quantity: z.number().int().min(1).max(10), amount: z.number().int().nonnegative() });
const orderSchema = z.object({
  id: z.uuid(), requestId: z.uuid(), createdAt: z.iso.datetime(), lines: z.array(lineSchema).max(8),
  subtotal: z.number().int().nonnegative(), shipping: z.number().int().nonnegative(),
  tax: z.number().int().nonnegative(), total: z.number().int().nonnegative(),
  state: z.string().max(2), postalCode: z.string().regex(/^[1-9][0-9]{5}$/),
});
const sessionSchema = z.object({ id: z.uuid(), expiresAt: z.number().int().positive(), orders: z.array(orderSchema).max(3), brand: demoBrandSchema.optional() });
export type DemoSession = z.infer<typeof sessionSchema>;
export type DemoOrder = z.infer<typeof orderSchema>;
export function newDemoSession(): DemoSession { return { id: randomUUID(), expiresAt: Math.floor(Date.now() / 1000) + 7200, orders: [] }; }
function key() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("Demo session secret is unavailable.");
  return createHash("sha256").update("shop-public-demo-session-v1\0").update(secret).digest();
}
export async function sealDemoSession(session: DemoSession) {
  const bounded = sessionSchema.parse(session);
  while (true) {
    const token = await new EncryptJWT({ data: bounded })
      .setProtectedHeader({ alg: "dir", enc: "A256GCM" }).setIssuer("shop-public-demo")
      .setIssuedAt().setExpirationTime(bounded.expiresAt).encrypt(key());
    if (token.length <= 3600) {
      session.orders = bounded.orders;
      return token;
    }
    if (bounded.orders.length <= 1) throw new Error("Demo session is full.");
    bounded.orders.pop();
  }
}
export async function openDemoSession(token?: string): Promise<DemoSession | null> {
  if (!token || token.length > 3600) return null;
  try {
    const { payload } = await jwtDecrypt(token, key(), { issuer: "shop-public-demo", keyManagementAlgorithms: ["dir"], contentEncryptionAlgorithms: ["A256GCM"] });
    return sessionSchema.parse(payload.data);
  } catch { return null; }
}
export async function currentDemoSession() {
  return openDemoSession((await cookies()).get(demoCookie)?.value);
}
export const demoCookieOptions = {
  httpOnly: true, sameSite: "strict" as const, path: "/", maxAge: 7200,
  secure: process.env.SHOP_PUBLIC_DEMO_LOCAL_TEST !== "1",
};
