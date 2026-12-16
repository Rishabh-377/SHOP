import { createHmac, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import bcrypt from "bcryptjs";
import { TOTP, Secret } from "otpauth";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { Prisma, PrismaClient } from "@/generated/prisma/client";
import { POST as webhook } from "@/app/api/webhooks/razorpay/route";
import { GET as status } from "@/app/orders/[id]/status/route";
import { POST as confirm } from "@/app/orders/[id]/razorpay-confirm/route";
import { createDatabaseAdapter } from "../../scripts/prisma-adapter.cjs";
import { priceCheckout } from "./checkout-pricing";
import { captureEvidence, refundLedgerEvidence } from "./financial-evidence";
import { grantGuestOrderAccess, findAccessibleOrder } from "./order-access";
import { prepareRazorpay, reconcileRazorpayPayment } from "./razorpay-checkout";
import { expireRazorpayReservations, pollRazorpayCheckouts, runRazorpayMaintenance } from "./razorpay-maintenance";
import { executeRazorpayRefund, reconcileRazorpayRefund } from "./razorpay-refunds";
import { razorpayConfig, validRazorpaySignature, type RazorpayClient } from "./razorpay";
import { resolveRazorpayException } from "./razorpay-exception-resolution";
import { freshStaffGuard, staffMutationGuard } from "./staff-security";
import { newMfaSeed, sealSeed } from "./staff-mfa-crypto";
import { approveRefund, requestRefund } from "./refunds";

const fixture = vi.hoisted(() => ({ db: null as unknown as PrismaClient, customer: null as { userId: string } | null,
  cookies: new Map<string, { value: string }>() }));
vi.mock("./prisma", () => ({ get prisma() { return fixture.db; } }));
vi.mock("./auth", () => ({ getCurrentCustomer: async () => fixture.customer }));
vi.mock("next/headers", () => ({ cookies: async () => ({
  get: (key: string) => fixture.cookies.get(key),
  set: (key: string, value: string) => fixture.cookies.set(key, { value }),
}) }));
vi.mock("./shared-rate-limit", () => ({ trustedClient: () => "fixture", takeLimit: async () => true }));

const scratch = mkdtempSync(join(tmpdir(), "shop-razorpay-"));
const pg = process.env.SHOP_PHASE5C_POSTGRES_URL;
const delivery = { country: "IN" as const, state: "27" as const, postalCode: "400001" };
const address = { ...delivery, name: "Synthetic Customer", phone: "+919876543210", street: "Fixture Lane",
  locality: "Fixture locality", landmark: "", city: "Mumbai" };
const keySecret = "SyntheticProviderKeyForTests";
const webhookSecret = "IndependentSyntheticWebhookKey";
const account = "acc_ShopFixture";
const origin = "http://127.0.0.1:38549";
let secondary: PrismaClient;

function client() {
  return { createOrder: vi.fn<RazorpayClient["createOrder"]>(), order: vi.fn<RazorpayClient["order"]>(),
    payment: vi.fn<RazorpayClient["payment"]>(), payments: vi.fn<RazorpayClient["payments"]>(),
    refund: vi.fn<RazorpayClient["refund"]>(), refunds: vi.fn<RazorpayClient["refunds"]>(),
    createRefund: vi.fn<RazorpayClient["createRefund"]>() };
}
const signature = (secret: string, payload: string) => createHmac("sha256", secret).update(payload).digest("hex");
const noNetwork = () => { throw new Error("Fixture never contacts Razorpay."); };

beforeAll(async () => {
  const url = pg && new URL(pg);
  if (url) url.searchParams.set("schema", "razorpay_" + randomUUID().replaceAll("-", ""));
  const file = join(scratch, "payments.db");
  const target = url ? url.href : "file:" + file;
  if (!pg) writeFileSync(file, "", { flag: "wx" });
  const Client = pg && process.env.SHOP_PHASE5C_POSTGRES_CLIENT ?
    createRequire(import.meta.url)(process.env.SHOP_PHASE5C_POSTGRES_CLIENT).PrismaClient as typeof PrismaClient : PrismaClient;
  execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "db", "push", "--config",
    pg ? "prisma.postgresql.config.ts" : "prisma7.config.ts"], { env: { ...process.env, DATABASE_URL: target }, stdio: ["ignore", "ignore", "inherit"] });
  fixture.db = new Client({ adapter: createDatabaseAdapter(target) });
  secondary = new Client({ adapter: createDatabaseAdapter(target) });
  for (const [key, value] of Object.entries({
    SHOP_ENV: "razorpay-sandbox", SHOP_DISABLE_PAYMENTS: "0", SHOP_ENABLE_RAZORPAY_TEST_PAYMENTS: "1", SHOP_ENABLE_RAZORPAY_TEST_REFUNDS: "1",
    SHOP_RAZORPAY_AUTO_CAPTURE: "1", RAZORPAY_KEY_ID: "rzp_test_SyntheticFixture", RAZORPAY_KEY_SECRET: keySecret,
    RAZORPAY_WEBHOOK_SECRET: webhookSecret, RAZORPAY_ACCOUNT_ID: account, NEXT_PUBLIC_APP_URL: origin, VERCEL_ENV: "",
    DATABASE_URL: "file:" + join(scratch, "prisma", "india-demo.db"),
  })) vi.stubEnv(key, value);
  vi.stubGlobal("fetch", vi.fn(noNetwork));
  await fixture.db.indianCommerceSettings.create({ data: { id: "store", configuration: JSON.stringify({
    merchant: { legalName: "Fixture Test Shop", tradeName: "", registration: "REGULAR", gstin: "27AAAAA0000A1Z2",
      registeredAddress: "Synthetic premises", dispatchAddress: "Synthetic premises", supplierState: "27",
      dispatchState: "27", priceMode: "EXCLUSIVE", invoicePrefix: "SIM", eInvoice: "B2C_OUTSIDE_MANDATE" },
    shipping: { coverageReference: "Synthetic", excludedPins: [], zones: [{ name: "Fixture shipping", state: "27", priority: 10,
      pins: ["400001"], ranges: [], price: 0, freeAt: null, estimatedDays: [2, 3] }] },
  }) } });
}, 30_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await fixture.db?.$disconnect();
  await secondary?.$disconnect();
  rmSync(scratch, { recursive: true, force: true });
});

async function cart(priceInCents = 20_000, inventoryCount = 1, currency = "inr") {
  const suffix = randomUUID();
  const product = await fixture.db.product.create({ data: { title: "Fixture book", slug: suffix, description: "Synthetic item",
    sku: "SYNTHETIC-" + suffix, imageUrl: "/demo/image-unavailable.webp", currency, priceInCents, inventoryCount, isActive: true } });
  if (currency === "inr") await fixture.db.productTaxClassification.create({ data: {
    productId: product.id, effectiveFrom: "2025-01-01", classification: JSON.stringify({
      hsn: "0000", effectiveFrom: "2025-01-01", rateBps: 1200, treatment: "TAXABLE", authority: "Synthetic test",
    }),
  } });
  const coupon = await fixture.db.coupon.create({ data: { code: "RZ-" + suffix.slice(0, 12).toUpperCase(), currency,
    discountType: "FIXED", discountValue: 1, maxUses: 1 } });
  const items = [{ productId: product.id, quantity: 1 }];
  const quote = currency === "inr" ? await priceCheckout(fixture.db, { items, destination: delivery }) : null;
  return { product, coupon, quote, input: { items, attemptId: randomUUID(), quoteHash: quote?.quoteHash ?? "0".repeat(64),
    address, email: "razorpay-customer@example.test" } };
}

function evidence(total: number, receipt: string, reference: string, index: string) {
  const order = { id: "order_" + index, currency: "INR", amount: total, amount_due: 0, amount_paid: total,
    notes: { shop_checkout: reference }, status: "paid" as const, receipt };
  const payment = { id: "pay_" + index, currency: "INR", order_id: order.id, amount: total, status: "captured" as const,
    captured: true, amount_refunded: 0 };
  return { order, payment };
}

async function checkout(userId: string | null = null, useCoupon = false) {
  const sample = await cart();
  const api = client();
  const config = razorpayConfig()!;
  const quote = useCoupon ? await priceCheckout(fixture.db, { items: sample.input.items, destination: delivery, couponCode: sample.coupon.code }) : sample.quote;
  const input = { ...sample.input, quoteHash: quote?.quoteHash ?? "0".repeat(64), ...(useCoupon ? { couponCode: sample.coupon.code } : {}) };
  api.createOrder.mockImplementation(async (total, receipt, reference) => ({
    ...evidence(total, receipt, reference, reference.slice(0, 16)).order, status: "created", amount_due: total, amount_paid: 0,
  }));
  const result = await prepareRazorpay(input, userId, config, api);
  if (!("reference" in result) || !result.orderId) throw new Error("No checkout reference.");
  const [total, receipt, attemptId] = api.createOrder.mock.calls[0];
  const verified = evidence(total, receipt, attemptId, attemptId.slice(0, 16));
  api.order.mockResolvedValue(verified.order);
  api.payment.mockResolvedValue(verified.payment);
  api.payments.mockResolvedValue({ items: [verified.payment] });
  return { ...sample, ...verified, config, api, result, attemptId, input };
}

it("restricts the provider to the TEST profile, localhost, disposable storage and confirmed auto capture", () => {
  expect(razorpayConfig()?.environment).toBe("TEST");
  const changes = { RAZORPAY_KEY_ID: "invalid", SHOP_RAZORPAY_AUTO_CAPTURE: "0", DATABASE_URL: "file:/operational.db",
    NEXT_PUBLIC_APP_URL: "https://fixture.example.test", SHOP_ENV: "production" };
  for (const [key, value] of Object.entries(changes)) {
    const saved = process.env[key]!;
    process.env[key] = value;
    expect(razorpayConfig()).toBeNull();
    process.env[key] = saved;
  }
});

it("rejects amounts outside the sandbox bounds and revisions before submitting a provider order", async () => {
  const api = client();
  const config = razorpayConfig()!;
  for (const price of [1, 50_000_000]) {
    const sample = await cart(price);
    await expect(prepareRazorpay(sample.input, null, config, api)).rejects.toThrow("payment range");
  }
  const sample = await cart();
  expect(await prepareRazorpay({ ...sample.input, quoteHash: "0".repeat(64) }, null, config, api)).toHaveProperty("revised");
  const usd = await cart(5000, 2, "usd");
  await expect(prepareRazorpay(usd.input, null, config, api)).rejects.toThrow();
  expect(api.createOrder).not.toHaveBeenCalled();
});

it("claims one order creation across concurrent requests and never repeats an uncertain request", async () => {
  const { input, product } = await cart();
  const api = client();
  const config = razorpayConfig()!;
  api.createOrder.mockRejectedValue(new Error("Unknown result after transport timeout."));
  const [first, second] = await Promise.all([prepareRazorpay(input, null, config, api), prepareRazorpay(input, null, config, api)]);
  expect(first).toMatchObject({ pending: true });
  expect(second).toEqual(first);
  expect(await prepareRazorpay(input, null, config, api)).toEqual(first);
  expect(api.createOrder).toHaveBeenCalledTimes(1);
  expect(await secondary.product.findUnique({ where: { id: product.id } })).toMatchObject({ reservedCount: 1, inventoryCount: 0 });
});

it("records exactly one order and stock/coupon capture across concurrent authoritative confirmations", async () => {
  const user = await fixture.db.user.create({ data: { role: "CUSTOMER", email: "owner-razorpay@example.test", passwordHash: "fixture" } });
  const s = await checkout(user.id, true);
  expect(s.order.amount).toBe(s.quote!.snapshot.total - 1);
  expect(await reconcileRazorpayPayment(s.config, s.order, { ...s.payment, captured: false, status: "authorized" })).toBe("OPEN");
  expect(await Promise.all(Array.from({ length: 3 }, () => reconcileRazorpayPayment(s.config, s.order, s.payment)))).toEqual(["PAID", "PAID", "PAID"]);
  const order = await secondary.order.findUniqueOrThrow({ where: { orderNumber: s.result.reference } });
  expect(order).toMatchObject({ userId: user.id, totalAmount: s.payment.amount, paymentStatus: "PAID", paymentIntentId: null, currency: "inr" });
  expect(JSON.parse(order.financialSnapshot!)).toMatchObject({ provider: "RAZORPAY", environment: "TEST", shippingAddress: address, tax: s.quote!.snapshot.tax });
  expect(await secondary.coupon.findUnique({ where: { id: s.coupon.id } })).toMatchObject({ currentUses: 1 });
  expect(await secondary.inventoryMovement.count({ where: { reference: s.attemptId, type: "CAPTURE" } })).toBe(1);
  expect(await reconcileRazorpayPayment(s.config, s.order, { ...s.payment, id: s.payment.id + "second" })).toBe("RECONCILE");
});

it("quarantines the wrong amount, wrong currency and cross-account evidence", async () => {
  const s = await checkout();
  for (const payment of [{ ...s.payment, amount: s.payment.amount + 1 }, { ...s.payment, currency: "USD" }]) {
    expect(await reconcileRazorpayPayment(s.config, s.order, payment)).toBe("RECONCILE");
  }
  expect(await reconcileRazorpayPayment({ ...s.config, account: "acc_Different" }, s.order, s.payment)).toBe("RECONCILE");
  expect(await reconcileRazorpayPayment(s.config, s.order, { ...s.payment, order_id: "order_Unknown" })).toBe("UNKNOWN");
  expect(await secondary.order.count({ where: { orderNumber: s.result.reference } })).toBe(0);
});

it("expires a stock hold exactly once and keeps late captures out of fulfillment", async () => {
  const s = await checkout(null, true);
  const now = new Date();
  await fixture.db.checkoutAttempt.update({ where: { id: s.attemptId }, data: { reservationExpiresAt: new Date(now.getTime() - 1) } });
  await expireRazorpayReservations(s.config, now);
  await expireRazorpayReservations(s.config, now);
  expect(await reconcileRazorpayPayment(s.config, s.order, s.payment)).toBe("RECONCILE");
  expect(await secondary.order.count({ where: { orderNumber: s.result.reference } })).toBe(0);
  expect(await secondary.stockReservation.findFirst({ where: { attemptId: s.attemptId } })).toMatchObject({ status: "RELEASED", releaseReason: "RAZORPAY_LOCAL_EXPIRY" });
  expect(await secondary.product.findUnique({ where: { id: s.product.id } })).toMatchObject({ inventoryCount: 1, reservedCount: 0 });
  expect(await secondary.coupon.findUnique({ where: { id: s.coupon.id } })).toMatchObject({ currentUses: 0 });
  expect(await secondary.providerPaymentIssue.findFirst({ where: { attemptId: s.attemptId } })).toMatchObject({ reason: "CAPTURE_AFTER_LOCAL_EXPIRY" });
});

it("validates raw signatures, queues one delivery, and processes current evidence out of order", async () => {
  const s = await checkout();
  const body = JSON.stringify({ account_id: account, event: "payment.captured", payload: { payment: { entity: s.payment } } });
  const eventId = "evt_" + s.attemptId;
  const signed = (data: string, tag: string, id = eventId) => new Request(origin + "/api/webhooks/razorpay", { method: "POST",
    body: data, headers: { "x-razorpay-event-id": id, "x-razorpay-signature": tag } });
  const correct = signature(webhookSecret, body);
  expect((await webhook(signed(body, correct))).status).toBe(202);
  expect((await webhook(signed(body, correct))).status).toBe(202);
  expect((await webhook(signed(body + " ", correct))).status).toBe(400);
  expect((await webhook(signed(body, signature(keySecret, body)))).status).toBe(400);
  expect((await webhook(signed(body + " ", signature(webhookSecret, body + " ")))).status).toBe(409);
  expect(await fixture.db.providerWebhookEvent.count({ where: { providerOrderId: s.order.id } })).toBe(1);
  await runRazorpayMaintenance(s.config, s.api, new Date(), noNetwork);
  const older = body.replace("payment.captured", "payment.failed");
  expect((await webhook(signed(older, signature(webhookSecret, older), eventId + "_old"))).status).toBe(202);
  await runRazorpayMaintenance(s.config, s.api, new Date(), noNetwork);
  expect(await secondary.order.count({ where: { orderNumber: s.result.reference } })).toBe(1);
});

it("protects payment status, guest order access, and browser confirmation", async () => {
  const s = await checkout();
  const route = { params: Promise.resolve({ id: s.result.reference }) };
  const url = origin + "/orders/" + s.result.reference;
  const orderStatus = () => status(new Request(url + "/status"), route);
  const response = (body: object) => new Request(url + "/razorpay-confirm", {
    method: "POST", body: JSON.stringify(body), headers: { origin, "content-type": "application/json" },
  });
  const correct = signature(keySecret, s.order.id + "|" + s.payment.id);
  const body = { razorpay_order_id: s.order.id, razorpay_payment_id: s.payment.id, razorpay_signature: correct };
  expect(validRazorpaySignature(keySecret, s.order.id + "|" + s.payment.id, correct)).toBe(true);
  expect((await orderStatus()).status).toBe(404);
  expect((await confirm(response(body), route)).status).toBe(404);
  await grantGuestOrderAccess(s.result.reference);
  expect((await orderStatus()).headers.get("cache-control")).toBe("private, no-store");
  expect((await confirm(response({ ...body, razorpay_order_id: "order_Bad" }), route)).status).toBe(400);
  expect((await confirm(response({ ...body, razorpay_signature: "0".repeat(64) }), route)).status).toBe(400);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.endsWith(s.order.id)) return Response.json(s.order);
    if (url.endsWith(s.payment.id)) return Response.json(s.payment);
    return noNetwork();
  }));
  try { expect(await (await confirm(response(body), route)).json()).toEqual({ status: "PAID" }); }
  finally { vi.stubGlobal("fetch", vi.fn(noNetwork)); }
  expect(await findAccessibleOrder(s.result.reference)).toMatchObject({ orderNumber: s.result.reference });
  fixture.cookies.clear();
  fixture.customer = { userId: "different-customer" };
  try {
    expect((await orderStatus()).status).toBe(404);
    expect(await findAccessibleOrder(s.result.reference)).toBeNull();
  } finally { fixture.customer = null; }
});

it("settles partial and remaining full refunds exactly once under independent approval and hides test payments outside the sandbox", async () => {
  const s = await checkout();
  await reconcileRazorpayPayment(s.config, s.order, s.payment);
  const order = await fixture.db.order.findUniqueOrThrow({ where: { orderNumber: s.result.reference } });
  const actor = (email: string) => fixture.db.user.create({ data: { email, role: "ADMIN", staffRole: "OWNER", passwordHash: "fixture" } });
  const requester = await actor("razorpay-requester@example.test");
  const approver = await actor("razorpay-approver@example.test");
  const guard = async () => true;
  const providerHistory: Awaited<ReturnType<RazorpayClient["refund"]>>[] = [];
  const api = client();
  api.refunds.mockImplementation(async () => ({ items: [...providerHistory] }));
  api.payment.mockImplementation(async () => ({ ...s.payment,
    amount_refunded: providerHistory.filter(item => item.status === "processed").reduce((sum, item) => sum + item.amount, 0) }));
  api.createRefund.mockImplementation(async (payment_id, amount, key, reference) => {
    const entry = { id: "rfnd_" + (providerHistory.length + 1), payment_id, amount, currency: "INR",
      status: "pending" as const, notes: { shop_refund: reference }, receipt: key.slice(0, 40) };
    providerHistory.push(entry);
    // Simulate loss of the response after Razorpay accepted the request.
    if (providerHistory.length === 1) throw new Error("Unconfirmed transport.");
    return entry;
  });
  for (const amount of [100, order.totalAmount - 100]) {
    const input = { amount, orderId: order.id, actor: requester.id, reason: "CUSTOMER_REQUEST" as const, key: randomUUID() };
    expect(await requestRefund({ ...input, amount: 99 }, guard)).toBeNull();
    if (amount === 100) expect(await requestRefund({ ...input, amount: order.totalAmount - 1 }, guard)).toBeNull();
    const request = await requestRefund(input, guard);
    expect(request).toMatchObject({ source: "RAZORPAY", currency: "inr", razorpayPaymentId: s.payment.id });
    expect(await requestRefund({ ...input, amount: order.totalAmount, key: randomUUID() }, guard)).toBeNull();
    const id = request!.id;
    expect(await approveRefund(id, requester.id, guard)).toBeNull();
    expect(await approveRefund(id, approver.id, async () => false)).toBeNull();
    expect(await approveRefund(id, approver.id, guard)).toMatchObject({ status: "PENDING" });
    const now = new Date();
    await Promise.all([executeRazorpayRefund(s.config, api, id, now), executeRazorpayRefund(s.config, api, id, now)]);
    const external = providerHistory.at(-1)!;
    if (providerHistory.length === 1) await executeRazorpayRefund(s.config, api, id, new Date(now.getTime() + 121_000));
    expect(await secondary.refund.findUnique({ where: { id } })).toMatchObject({ status: "PENDING", providerRefundId: external.id });
    external.status = "processed";
    await Promise.all([reconcileRazorpayRefund(s.config, api, external), reconcileRazorpayRefund(s.config, api, external)]);
    expect(await refundLedgerEvidence(secondary, false, [id])).toEqual(new Map([[id, "VERIFIED_SETTLED"]]));
  }
  expect(api.createRefund).toHaveBeenCalledTimes(2);
  expect(await secondary.refund.aggregate({ where: { orderId: order.id, status: "SUCCEEDED" }, _sum: { amount: true } })).toMatchObject({ _sum: { amount: order.totalAmount } });
  expect(await secondary.product.findUnique({ where: { id: s.product.id } })).toMatchObject({ reservedCount: 0, inventoryCount: 0 });
  const count = async () => secondary.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT id FROM (${captureEvidence(false)}) c WHERE id = ${order.id}`);
  expect(await count()).toEqual([{ id: order.id }]);
  process.env.SHOP_ENV = "local-development";
  try { expect(await count()).toEqual([]); } finally { process.env.SHOP_ENV = "razorpay-sandbox"; }
});

it("admits only one of two distinct buyers for the last unit", async () => {
  const { input, product } = await cart();
  const api = client();
  const config = razorpayConfig()!;
  api.createOrder.mockImplementation(async (total, receipt, reference) =>
    evidence(total, receipt, reference, reference.slice(0, 16)).order);
  const results = await Promise.allSettled([
    prepareRazorpay(input, null, config, api),
    prepareRazorpay({ ...input, attemptId: randomUUID(), email: "another-fixture@example.test" }, null, config, api),
  ]);
  expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
  expect(api.createOrder).toHaveBeenCalledTimes(1);
  expect(await secondary.product.findUnique({ where: { id: product.id } })).toMatchObject({ inventoryCount: 0, reservedCount: 1 });
});

it("rolls back a failed stock capture and recovers once the isolated fixture is corrected", async () => {
  const s = await checkout();
  await fixture.db.product.update({ where: { id: s.product.id }, data: { reservedCount: 0 } });
  expect(await reconcileRazorpayPayment(s.config, s.order, s.payment)).toBe("RECONCILE");
  expect(await secondary.checkoutAttempt.findUnique({ where: { id: s.attemptId } })).toMatchObject({ status: "OPEN" });
  expect(await secondary.order.count({ where: { orderNumber: s.result.reference } })).toBe(0);
  await fixture.db.product.update({ where: { id: s.product.id }, data: { reservedCount: 1 } });
  expect(await reconcileRazorpayPayment(s.config, s.order, s.payment)).toBe("PAID");
  expect(await secondary.inventoryMovement.count({ where: { reference: s.attemptId, type: "CAPTURE" } })).toBe(1);
  expect(await secondary.providerPaymentIssue.count({ where: { attemptId: s.attemptId, resolvedAt: null } })).toBe(0);
});

it("records unexpected provider refunds, quarantines invalid currency and blocks further spending", async () => {
  const s = await checkout();
  await reconcileRazorpayPayment(s.config, s.order, s.payment);
  const order = await fixture.db.order.findUniqueOrThrow({ where: { orderNumber: s.result.reference } });
  const staff = await fixture.db.user.create({ data: { role: "ADMIN", staffRole: "OWNER",
    email: "razorpay-external-refund@example.test", passwordHash: "fixture" } });
  const payload = { id: "rfnd_ExternalFixture", amount: 50, currency: "INR", payment_id: s.payment.id,
    status: "processed" as const, receipt: null, notes: {} };
  s.api.payment.mockResolvedValue({ ...s.payment, amount_refunded: 50 });
  await reconcileRazorpayRefund(s.config, s.api, { ...payload, id: "rfnd_IncorrectCurrency", currency: "USD" });
  expect(await secondary.refund.count({ where: { providerRefundId: "rfnd_IncorrectCurrency" } })).toBe(0);
  await reconcileRazorpayRefund(s.config, s.api, payload);
  await reconcileRazorpayRefund(s.config, s.api, payload);
  expect(await secondary.refund.count({ where: { providerRefundId: payload.id } })).toBe(1);
  expect(await requestRefund({ orderId: order.id, actor: staff.id, amount: 50,
    reason: "CUSTOMER_REQUEST", key: randomUUID() }, async () => true)).toBeNull();
});

async function staffActor(role = "OWNER") {
  const seed = newMfaSeed();
  const password = randomUUID();
  vi.stubEnv("SHOP_MFA_ACTIVE_KEY", "fixture");
  vi.stubEnv("SHOP_MFA_KEYS", JSON.stringify({ fixture: Buffer.alloc(32, 1).toString("base64") }));
  const user = await fixture.db.user.create({ data: { role: "ADMIN", staffRole: role,
    email: randomUUID() + "@example.test", passwordHash: await bcrypt.hash(password, 4) } });
  await fixture.db.staffAuthenticator.create({ data: { userId: user.id, secret: sealSeed(seed, user.id, "authenticator"), lastStep: -1 } });
  const session = await fixture.db.staffSession.create({ data: { userId: user.id, digest: randomUUID(),
    version: 0, seenAt: new Date(), expiresAt: new Date(Date.now() + 600_000) } });
  const actor = { userId: user.id, version: 0, sessionId: session.id };
  const totp = new TOTP({ secret: Secret.fromBase32(seed) });
  return { actor, user, session, fresh: (key: string, code = totp.generate()) =>
    freshStaffGuard(actor, "reconciliation.write", "RAZORPAY_EXCEPTION_RESOLUTION", key, password, code),
  current: staffMutationGuard(actor, "reconciliation.write") };
}

it("releases a verified failed refund for a new independent operation and keeps its original key and audit", async () => {
  const s = await checkout();
  await reconcileRazorpayPayment(s.config, s.order, s.payment);
  const order = await fixture.db.order.findUniqueOrThrow({ where: { orderNumber: s.result.reference } });
  const requester = await staffActor();
  const approver = await staffActor();
  const official = await staffActor();
  const input = { orderId: order.id, actor: requester.user.id, reason: "CUSTOMER_REQUEST" as const, amount: order.totalAmount };
  const original = (await requestRefund({ ...input, key: randomUUID() }, async () => true))!;
  await approveRefund(original.id, approver.user.id, async () => true);
  const failed = { id: "rfnd_FailedOriginal", payment_id: s.payment.id, amount: original.amount, currency: "INR",
    status: "failed" as const, notes: { shop_refund: original.id }, receipt: original.razorpayIdempotencyKey!.slice(0, 40) };
  await reconcileRazorpayRefund(s.config, s.api, failed);
  expect(await requestRefund({ ...input, key: randomUUID() }, async () => true)).toBeNull();
  const issue = await fixture.db.providerPaymentIssue.findFirstOrThrow({ where: { attemptId: s.attemptId, reason: "PROVIDER_REFUND_FAILED" } });
  s.api.refund.mockResolvedValue(failed);
  s.api.refunds.mockResolvedValue({ items: [failed] });
  const review = { key: issue.key, actor: official.user.id, reason: "Verified terminal provider failure",
    orderId: s.order.id, paymentId: s.payment.id, refundId: failed.id };
  expect(await resolveRazorpayException(s.config, s.api, review, official.fresh(issue.key), official.current)).toBe(true);
  expect(await secondary.refund.findUniqueOrThrow({ where: { id: original.id } })).toMatchObject({
    status: "FAILED", razorpayIdempotencyKey: original.razorpayIdempotencyKey, providerRefundId: failed.id,
  });
  const next = (await requestRefund({ ...input, key: randomUUID() }, async () => true))!;
  expect(next.razorpayIdempotencyKey).not.toBe(original.razorpayIdempotencyKey);
  expect(await approveRefund(next.id, requester.user.id, async () => true)).toBeNull();
  expect(await approveRefund(next.id, approver.user.id, async () => true)).toMatchObject({ status: "PENDING" });
  expect(await secondary.auditLog.count({ where: { targetId: issue.key, userId: official.user.id, action: "RAZORPAY_EXCEPTION_RESOLVED" } })).toBe(1);
});

it("requires full verified corrective refunds for late captures, accepts one fresh authorized resolution and makes no order", async () => {
  const s = await checkout();
  const now = new Date();
  await fixture.db.checkoutAttempt.update({ where: { id: s.attemptId }, data: { reservationExpiresAt: new Date(now.getTime() - 1) } });
  await expireRazorpayReservations(s.config, now);
  expect(await reconcileRazorpayPayment(s.config, s.order, s.payment)).toBe("RECONCILE");
  const issue = await fixture.db.providerPaymentIssue.findFirstOrThrow({ where: { attemptId: s.attemptId, reason: "CAPTURE_AFTER_LOCAL_EXPIRY" } });
  const full = { id: "rfnd_LateCorrection", payment_id: s.payment.id, amount: s.payment.amount, currency: "INR",
    status: "processed" as const, notes: {}, receipt: null };
  const input = { key: issue.key, orderId: s.order.id, paymentId: s.payment.id, refundId: full.id, reason: "Verified dashboard refund" };
  const official = await staffActor();
  const unsafe = await staffActor("CATALOG");
  const revoked = await staffActor();
  const revokedDuringCheck = await staffActor();
  const partialReviewer = await staffActor();
  const wrongReferenceReviewer = await staffActor();
  await fixture.db.staffSession.update({ where: { id: revoked.session.id }, data: { revokedAt: new Date() } });
  const good = { ...input, actor: official.user.id };
  expect(await resolveRazorpayException(s.config, s.api, good, official.fresh(issue.key, ""), official.current)).toBe(false);
  expect(await resolveRazorpayException(s.config, s.api, { ...good, actor: unsafe.user.id }, unsafe.fresh(issue.key), unsafe.current)).toBe(false);
  expect(await resolveRazorpayException(s.config, s.api, { ...good, actor: revoked.user.id }, revoked.fresh(issue.key), revoked.current)).toBe(false);
  expect(await resolveRazorpayException({ ...s.config, account: "acc_Different" }, s.api, good, official.fresh(issue.key), official.current)).toBe(false);

  const partial = { ...full, amount: full.amount - 100 };
  s.api.payment.mockResolvedValue({ ...s.payment, amount_refunded: partial.amount });
  s.api.refunds.mockResolvedValue({ items: [partial] });
  s.api.refund.mockResolvedValue(partial);
  expect(await resolveRazorpayException(s.config, s.api, { ...good, actor: partialReviewer.user.id },
    partialReviewer.fresh(issue.key), partialReviewer.current)).toBe(false);
  expect(await resolveRazorpayException(s.config, s.api, { ...good, actor: wrongReferenceReviewer.user.id, refundId: "rfnd_Wrong" },
    wrongReferenceReviewer.fresh(issue.key), wrongReferenceReviewer.current)).toBe(false);
  expect(await secondary.providerPaymentIssue.findUnique({ where: { key: issue.key } })).toMatchObject({ resolvedAt: null });

  s.api.payment.mockResolvedValue({ ...s.payment, status: "refunded", amount_refunded: full.amount });
  s.api.refunds.mockResolvedValue({ items: [full] });
  s.api.refund.mockResolvedValue(full);
  s.api.refund.mockImplementationOnce(async () => {
    await fixture.db.staffSession.update({ where: { id: revokedDuringCheck.session.id }, data: { revokedAt: new Date() } });
    return full;
  });
  expect(await resolveRazorpayException(s.config, s.api, { ...good, actor: revokedDuringCheck.user.id },
    revokedDuringCheck.fresh(issue.key), revokedDuringCheck.current)).toBe(false);
  expect(await resolveRazorpayException(s.config, s.api, good, official.fresh(issue.key), official.current)).toBe(true);
  expect(await resolveRazorpayException(s.config, s.api, good, official.fresh(issue.key), official.current)).toBe(false);
  expect(await secondary.order.count({ where: { orderNumber: s.result.reference } })).toBe(0);
  const resolved = await secondary.providerPaymentIssue.findUniqueOrThrow({ where: { key: issue.key } });
  expect(resolved).toMatchObject({ reason: "CAPTURE_AFTER_LOCAL_EXPIRY", providerReference: s.payment.id, resolutionActor: official.user.id });
  expect(JSON.parse(resolved.resolutionEvidence!)).toMatchObject({ paymentId: s.payment.id, evidenceRefundId: full.id, localOrderId: null,
    amountRefunded: full.amount });
});

it("recovers a payment older than 24 hours without a webhook, using one worker lease", async () => {
  const s = await checkout();
  const now = new Date();
  const past = new Date(now.getTime() - 36 * 3_600_000);
  await fixture.db.providerCheckout.updateMany({ where: { attemptId: { not: s.attemptId } }, data: {
    pollNextAt: new Date(now.getTime() + 86_400_000),
  } });
  await fixture.db.providerCheckout.update({ where: { attemptId: s.attemptId }, data: {
    createdAt: past, pollNextAt: null, pollLeaseUntil: new Date(now.getTime() - 1),
  } });
  await fixture.db.checkoutAttempt.update({ where: { id: s.attemptId }, data: { reservationExpiresAt: past } });
  await expireRazorpayReservations(s.config, now);
  await Promise.all([pollRazorpayCheckouts(s.config, s.api, now), pollRazorpayCheckouts(s.config, s.api, now)]);
  expect(s.api.order).toHaveBeenCalledTimes(1);
  expect(await secondary.providerCheckout.findUnique({ where: { attemptId: s.attemptId } })).toMatchObject({
    pollLastAt: now, pollStoppedAt: now, pollLeaseUntil: null, pollFailures: 0,
  });
  expect(await secondary.providerPaymentIssue.findFirst({ where: { attemptId: s.attemptId } })).toMatchObject({ reason: "CAPTURE_AFTER_LOCAL_EXPIRY" });
  expect(await secondary.order.count({ where: { orderNumber: s.result.reference } })).toBe(0);
  expect(await secondary.providerWebhookEvent.count({ where: { providerOrderId: s.order.id } })).toBe(0);
});

it("backs off repeated provider timeouts and makes exhausted automatic recovery visible", async () => {
  const s = await checkout();
  let now = new Date();
  await fixture.db.providerCheckout.updateMany({ where: { attemptId: { not: s.attemptId } }, data: {
    pollNextAt: new Date(now.getTime() + 10 * 86_400_000),
  } });
  s.api.order.mockRejectedValue(new Error("Synthetic transport timeout"));
  for (let failure = 1; failure <= 8; failure++) {
    await pollRazorpayCheckouts(s.config, s.api, now);
    const saved = await secondary.providerCheckout.findUniqueOrThrow({ where: { attemptId: s.attemptId } });
    expect(saved).toMatchObject({ pollLastAt: now, pollFailures: failure, pollLastError: "PROVIDER_VERIFICATION_UNAVAILABLE", pollLeaseUntil: null });
    if (failure < 8) {
      expect(saved.pollNextAt!.getTime()).toBeGreaterThan(now.getTime());
      await pollRazorpayCheckouts(s.config, s.api, now);
      expect(s.api.order).toHaveBeenCalledTimes(failure);
      now = saved.pollNextAt!;
    }
  }
  await pollRazorpayCheckouts(s.config, s.api, new Date(now.getTime() + 86_400_000));
  expect(s.api.order).toHaveBeenCalledTimes(8);
  expect(await secondary.providerPaymentIssue.findFirst({ where: { attemptId: s.attemptId, resolvedAt: null } }))
    .toMatchObject({ reason: "PAYMENT_POLLING_REVIEW_REQUIRED", providerOrderId: s.order.id });
});

it("keeps an uncertain refund committed while pending and audits reconciliation of its original terminal receipt", async () => {
  const s = await checkout();
  await reconcileRazorpayPayment(s.config, s.order, s.payment);
  const order = await fixture.db.order.findUniqueOrThrow({ where: { orderNumber: s.result.reference } });
  const requester = await staffActor();
  const approver = await staffActor();
  const reviewer = await staffActor();
  const secondReviewer = await staffActor();
  const request = (await requestRefund({ orderId: order.id, actor: requester.user.id, reason: "CUSTOMER_REQUEST",
    amount: order.totalAmount, key: randomUUID() }, async () => true))!;
  await approveRefund(request.id, approver.user.id, async () => true);
  s.api.refunds.mockResolvedValue({ items: [] });
  s.api.createRefund.mockRejectedValue(new Error("Unconfirmed fixture request"));
  await executeRazorpayRefund(s.config, s.api, request.id);
  const issue = await secondary.providerPaymentIssue.findFirstOrThrow({ where: { attemptId: s.attemptId, reason: "REFUND_REQUEST_UNCONFIRMED" } });
  const known = { id: "rfnd_OriginalUnconfirmed", payment_id: s.payment.id, amount: request.amount, currency: "INR",
    status: "pending" as const, notes: { shop_refund: request.id }, receipt: request.razorpayIdempotencyKey!.slice(0, 40) };
  s.api.refund.mockResolvedValue(known);
  s.api.refunds.mockResolvedValue({ items: [known] });
  const input = { key: issue.key, orderId: s.order.id, paymentId: s.payment.id, refundId: known.id, reason: "Verified original refund" };
  expect(await resolveRazorpayException(s.config, s.api, { ...input, actor: reviewer.user.id },
    reviewer.fresh(issue.key), reviewer.current)).toBe(false);
  expect(await secondary.refund.findUnique({ where: { id: request.id } })).toMatchObject({ status: "PENDING", providerRefundId: null });
  const processed = { ...known, status: "processed" as const };
  s.api.payment.mockResolvedValue({ ...s.payment, status: "refunded", amount_refunded: known.amount });
  s.api.refund.mockResolvedValue(processed);
  s.api.refunds.mockResolvedValue({ items: [processed] });
  expect(await resolveRazorpayException(s.config, s.api, { ...input, actor: secondReviewer.user.id },
    secondReviewer.fresh(issue.key), secondReviewer.current)).toBe(true);
  expect(s.api.createRefund).toHaveBeenCalledTimes(1);
  expect(await secondary.refund.findUnique({ where: { id: request.id } })).toMatchObject({
    status: "SUCCEEDED", providerRefundId: known.id, razorpayIdempotencyKey: request.razorpayIdempotencyKey,
  });
});

it("escalates interrupted final webhook attempts and resolves only the authenticated failed event", async () => {
  const s = await checkout();
  const now = new Date();
  const id = randomUUID();
  await fixture.db.providerWebhookEvent.create({ data: { id, account: s.config.account, environment: s.config.environment,
    kind: "payment.failed", providerOrderId: s.order.id, reference: s.payment.id, digest: "fixture-digest",
    attempts: 8, retryAt: new Date(now.getTime() - 1) } });
  s.api.payment.mockResolvedValue({ ...s.payment, status: "failed", captured: false });
  s.api.payments.mockResolvedValue({ items: [] });
  s.api.refunds.mockResolvedValue({ items: [] });
  await runRazorpayMaintenance(s.config, s.api, now, noNetwork);
  const issue = await secondary.providerPaymentIssue.findFirstOrThrow({ where: { providerReference: id, reason: "WEBHOOK_RETRIES_EXHAUSTED" } });
  const staff = await staffActor();
  expect(await resolveRazorpayException(s.config, s.api, { key: issue.key, actor: staff.user.id, reason: "Authenticated failed payment attempt",
    orderId: s.order.id, paymentId: s.payment.id }, staff.fresh(issue.key), staff.current)).toBe(true);
  expect(await secondary.providerWebhookEvent.findUnique({ where: { id } })).toMatchObject({ processedAt: expect.any(Date), attempts: 8 });
  expect(await secondary.checkoutAttempt.findUnique({ where: { id: s.attemptId } })).toMatchObject({ status: "OPEN" });
  expect(await secondary.stockReservation.findFirst({ where: { attemptId: s.attemptId } })).toMatchObject({ status: "ACTIVE" });
});
