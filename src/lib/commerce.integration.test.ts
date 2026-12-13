import { createDatabaseAdapter } from "../../scripts/prisma-adapter.cjs";
import { DatabaseSync } from "node:sqlite";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaClient } from "@/generated/prisma/client";
import type Stripe from "stripe";
import { afterAll, beforeAll, afterEach, expect, it, vi } from "vitest";
import { approveRefund, claimRefundExecution, reconcileRefund, rejectRefund, requestRefund } from "./refunds";
import { executeRefund, processRefundEvent } from "./stripe-refunds";

// These cases exercise commerce invariants below the staff security boundary.
const fixtureFreshVerification = async () => true;

const fixture = vi.hoisted(() => ({
  client: null as unknown as PrismaClient,
  cleanup: vi.fn(),
  provider: { paymentIntents: { retrieve: vi.fn() }, refunds: { retrieve: vi.fn(), list: vi.fn(), create: vi.fn() } },
}));
vi.mock("./prisma", () => ({ get prisma() { return fixture.client; } }));
vi.mock("./reservation-cleanup", () => ({ cleanExpiredReservations: fixture.cleanup }));
vi.mock("./stripe", () => ({ stripe: fixture.provider }));
const directory = mkdtempSync(join(tmpdir(), "shop-commerce-test-"));
let independent: PrismaClient;
let admin: string;
let reviewer: string;
let customer: string;

beforeAll(async () => {
  const pgTarget = process.env.SHOP_PHASE5C_POSTGRES_URL;
  const target = pgTarget || `file:${join(directory, "commerce.db")}`;
  const Client = pgTarget && process.env.SHOP_PHASE5C_POSTGRES_CLIENT
    ? createRequire(import.meta.url)(process.env.SHOP_PHASE5C_POSTGRES_CLIENT).PrismaClient as typeof PrismaClient
    : PrismaClient;
  if (!pgTarget) {
    writeFileSync(join(directory, "commerce.db"), "", { flag: "wx" });
    execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "db", "push", "--config", "prisma7.config.ts"], {
      env: { ...process.env, DATABASE_URL: target }, stdio: ["ignore", "ignore", "inherit"],
    });
  }
  if (!pgTarget) {
    const db = new DatabaseSync(join(directory, "commerce.db"));
    try { createRequire(import.meta.url)("../../scripts/dev-database.cjs").applyCommerceMigrations(db); }
    finally { db.close(); }
  }
  fixture.client = new Client({ adapter: createDatabaseAdapter(target) });
  independent = new Client({ adapter: createDatabaseAdapter(target) });
  if (pgTarget) {
    expect(await independent.order.findUnique({ where: { id: "migration-order" } })).toMatchObject({
      currency: "usd", userId: "migration-owner", totalAmount: 1200, subtotalAmount: 1300, discountAmount: 200,
      shippingAmount: 100, taxAmount: 0, financialSnapshot: null, paymentIntentId: "pi_migration_fixture",
    });
    expect(await independent.checkoutAttempt.findUnique({ where: { id: "migration-attempt" } })).toMatchObject({
      status: "OPEN", currency: "usd", totalAmount: 1200, snapshot: "{}",
    });
    expect(await independent.user.findUnique({ where: { id: "migration-owner" } })).toMatchObject({
      role: "ADMIN", staffRole: "OWNER", staffVersion: 0, staffDisabledAt: null, passwordHash: "unusable-migration-fixture",
    });
  }
  const identities = await Promise.all(["ADMIN", "ADMIN", "CUSTOMER"].map(role => fixture.client.user.create({
    data: { email: `commerce-${randomUUID()}@example.test`, passwordHash: "unusable-test-fixture", staffRole: role === "ADMIN" ? "OWNER" : null, role },
  })));
  [admin, reviewer, customer] = identities.map(user => user.id);
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  await fixture.client?.$disconnect();
  await independent?.$disconnect();
  rmSync(directory, { recursive: true, force: true });
});

async function orderFixture(totalAmount = 1200) {
  const paymentIntentId = `pi_${randomUUID()}`;
  await fixture.client.checkoutAttempt.create({ data: {
    id: randomUUID(), paymentIntentId, status: "PAID", totalAmount, currency: "usd", quoteHash: "fixture", snapshot: "{}",
  } });
  const order = await fixture.client.order.create({ data: {
    paymentIntentId, totalAmount, paymentStatus: "PAID", customerEmail: "commerce-guest@example.test", userId: customer,
  } });
  const intent = { id: paymentIntentId, status: "succeeded", amount: totalAmount, amount_received: totalAmount, currency: "usd",
    livemode: false, latest_charge: { id: `ch_${randomUUID()}`, paid: true, captured: true, amount_captured: totalAmount,
      currency: "usd", payment_intent: paymentIntentId, livemode: false } } as Stripe.PaymentIntent;
  return { order, intent };
}

const requested = (orderId: string, actor: string, amount: number, key = randomUUID()) =>
  requestRefund({ orderId, actor, amount, reason: "CUSTOMER_REQUEST", key }, fixtureFreshVerification);

function outcome(intent: Stripe.PaymentIntent, data: Partial<Stripe.Refund> = {}) {
  return { id: `re_${randomUUID()}`, amount: 300, currency: "usd", status: "succeeded", payment_intent: intent.id,
    charge: (intent.latest_charge as Stripe.Charge).id, metadata: {}, ...data } as Stripe.Refund;
}

it("reserves only available funds and deduplicates the same staff request", async () => {
  const { order } = await orderFixture();
  const key = randomUUID();
  const refund = await requested(order.id, admin, 700, key);
  expect(refund?.amount).toBe(700);
  expect((await requested(order.id, admin, 700, key))?.id).toBe(refund?.id);
  expect(await requested(order.id, admin, 600, key)).toBeNull();
  expect(await requested(order.id, admin, 501)).toBeNull();
  expect(await requested(order.id, customer, 1)).toBeNull();
  expect(await independent.refund.count({ where: { orderId: order.id } })).toBe(1);
  expect(await rejectRefund(refund!.id, customer, "Invalid actor", fixtureFreshVerification)).toBe(false);
  expect(await rejectRefund(refund!.id, reviewer, "Approved cancellation of request", fixtureFreshVerification)).toBe(true);
  expect(await requested(order.id, admin, 1200)).not.toBeNull();
});

it("serializes competing commitments and requires a second administrator", async () => {
  const { order } = await orderFixture();
  const outcomes = await Promise.allSettled([requested(order.id, admin, 800), requested(order.id, reviewer, 800)]);
  const accepted = outcomes.flatMap(result => result.status === "fulfilled" && result.value ? [result.value] : []);
  expect(accepted).toHaveLength(1);
  const refund = accepted[0];
  expect(await approveRefund(refund.id, refund.requestedBy!, fixtureFreshVerification)).toBeNull();
  expect(await approveRefund(refund.id, customer, fixtureFreshVerification)).toBeNull();
  const approved = await approveRefund(refund.id, refund.requestedBy === admin ? reviewer : admin, fixtureFreshVerification);
  expect(approved?.status).toBe("PENDING");
  const leases = await Promise.allSettled([claimRefundExecution(refund.id, new Date()), claimRefundExecution(refund.id, new Date())]);
  expect(leases.filter(entry => entry.status === "fulfilled" && entry.value)).toHaveLength(1);
});

it("reconciles full refunds once and keeps the original purchase and stock separate", async () => {
  const { order, intent } = await orderFixture();
  const refund = await requested(order.id, admin, order.totalAmount);
  await approveRefund(refund!.id, reviewer, fixtureFreshVerification);
  const settled = outcome(intent, { amount: order.totalAmount, metadata: { shopRefundId: refund!.id } });
  await reconcileRefund(settled, intent, "event-success");
  await reconcileRefund(settled, intent, "event-duplicate");
  await reconcileRefund({ ...settled, status: "pending" }, intent, "event-older");
  expect(await independent.refund.findUnique({ where: { id: refund!.id } })).toMatchObject({ status: "SUCCEEDED" });
  expect(await independent.order.findUnique({ where: { id: order.id } })).toMatchObject({ totalAmount: order.totalAmount, paymentStatus: "PAID" });
  expect(await requested(order.id, admin, 1)).toBeNull();
});

it("imports partial external refunds, releases failed commitments and records mismatches", async () => {
  const { order, intent } = await orderFixture();
  await reconcileRefund(outcome(intent), intent, "external");
  const refund = await requested(order.id, admin, 900);
  expect(refund).not.toBeNull();
  await approveRefund(refund!.id, reviewer, fixtureFreshVerification);
  await reconcileRefund(outcome(intent, { status: "failed", amount: 900, metadata: { shopRefundId: refund!.id } }), intent, "failed");
  expect(await requested(order.id, admin, 900)).not.toBeNull();
  const mismatch = outcome(intent, { currency: "eur" });
  await reconcileRefund(mismatch, intent, "bad-currency");
  await reconcileRefund(mismatch, intent, "duplicate-bad-currency");
  await reconcileRefund(outcome(intent, { payment_intent: "pi_unknown" }), null, "no-order");
  expect(await independent.refundException.findMany({ where: { providerRefundId: mismatch.id } })).toHaveLength(1);
  expect(await independent.refundException.count({ where: { paymentIntentId: "pi_unknown", reason: "UNKNOWN_REFUND_PAYMENT" } })).toBe(1);
});

it("retries an uncertain provider response without issuing a second refund after reconciliation", async () => {
  vi.stubEnv("SHOP_ENABLE_STRIPE_TEST_REFUNDS", "1");
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture_only");
  const { order, intent } = await orderFixture();
  const refund = await requested(order.id, admin, 300);
  await approveRefund(refund!.id, reviewer, fixtureFreshVerification);
  const settled = outcome(intent, { metadata: { shopRefundId: refund!.id } });
  fixture.provider.paymentIntents.retrieve.mockResolvedValue(intent);
  fixture.provider.refunds.list.mockResolvedValueOnce({ has_more: false, data: [] })
    .mockResolvedValueOnce({ has_more: false, data: [settled] });
  fixture.provider.refunds.create.mockRejectedValueOnce(new Error("fixture timeout after execution"));
  const now = new Date();
  await executeRefund(refund!.id, now);
  expect(await independent.refund.findUnique({ where: { id: refund!.id } })).toMatchObject({ status: "PENDING" });
  await executeRefund(refund!.id, new Date(now.getTime() + 125_000));
  expect(fixture.provider.refunds.create).toHaveBeenCalledTimes(1);
  expect(fixture.provider.refunds.create.mock.calls[0][1]).toMatchObject({ idempotencyKey: `shop-refund-${refund!.id}` });
  expect(await independent.refund.findUnique({ where: { id: refund!.id } })).toMatchObject({ status: "SUCCEEDED" });
  fixture.provider.refunds.retrieve.mockResolvedValue(settled);
  const event = { id: "evt_fixture", type: "refund.created", livemode: false,
    data: { object: { ...settled, status: "pending" } } } as Stripe.Event;
  expect(await processRefundEvent(event)).toBe(true);
  expect(await independent.refund.count({ where: { orderId: order.id, status: "SUCCEEDED" } })).toBe(1);
});

async function returnFixture() {
  const { order } = await orderFixture();
  const product = await fixture.client.product.create({ data: { slug: `return-${randomUUID()}`, title: "Return fixture",
    description: "Synthetic item", imageUrl: "/demo/image-unavailable.webp", priceInCents: 1200, inventoryCount: 5, reservedCount: 2 } });
  const item = await fixture.client.orderItem.create({ data: { orderId: order.id, productId: product.id, quantity: 2, priceAtPurchase: 600 } });
  return { order, product, item };
}

it("requires eligible ownership and prevents overlapping item claims", async () => {
  const { requestReturn } = await import("./returns");
  const { order, item } = await returnFixture();
  const submit = (quantity: number, customerId = customer, key = randomUUID()) => requestReturn({
    orderId: order.id, access: { customerId }, key, reason: "DAMAGED", items: [{ itemId: item.id, quantity }],
  });
  expect(await submit(1)).toBeNull();
  await fixture.client.order.update({ where: { id: order.id }, data: { fulfillmentStatus: "DELIVERED" } });
  expect(await submit(1, admin)).toBeNull();
  expect(await submit(3)).toBeNull();
  const claims = await Promise.allSettled([submit(2), submit(2)]);
  expect(claims.filter(entry => entry.status === "fulfilled" && entry.value)).toHaveLength(1);
  expect(await independent.returnRequest.count({ where: { orderId: order.id } })).toBe(1);
});

it("serializes review and restores only inspected resellable units once", async () => {
  const { requestReturn, reviewReturn, inspectReturnItem, restockReturnItem } = await import("./returns");
  const { order, item, product } = await returnFixture();
  await fixture.client.order.update({ where: { id: order.id }, data: { fulfillmentStatus: "DELIVERED" } });
  const created = await requestReturn({ orderId: order.id, access: { customerId: customer }, key: randomUUID(),
    reason: "WRONG_ITEM", items: [{ itemId: item.id, quantity: 2 }] });
  const id = created!.id;
  const returnItem = await independent.returnItem.findFirstOrThrow({ where: { returnId: id } });
  const review = (stage: Parameters<typeof reviewReturn>[0]["stage"], actor = admin) =>
    reviewReturn({ id, actor, stage, reason: "Synthetic decision" }, fixtureFreshVerification);
  expect(await review("RECEIVE")).toBe(false);
  expect(await review("APPROVE", customer)).toBe(false);
  const approvals = await Promise.allSettled([review("APPROVE"), review("APPROVE", reviewer)]);
  expect(approvals.filter(entry => entry.status === "fulfilled" && entry.value)).toHaveLength(1);
  expect(await review("AWAIT_RETURN")).toBe(true);
  expect(await review("RECEIVE")).toBe(true);
  expect(await review("COMPLETE_INSPECTION")).toBe(false);
  expect(await inspectReturnItem({ id, actor: admin, received: 3, itemId: returnItem.id,
    disposition: "RESELLABLE", reason: "Over quantity" }, fixtureFreshVerification)).toBe(false);
  expect(await inspectReturnItem({ id, actor: admin, received: 1, itemId: returnItem.id,
    disposition: "RESELLABLE", reason: "Approved inspection" }, fixtureFreshVerification)).toBe(true);
  expect(await review("COMPLETE_INSPECTION")).toBe(true);
  const restore = (actor: string) => restockReturnItem({ id, actor, itemId: returnItem.id, reason: "Received in sellable condition" }, fixtureFreshVerification);
  const restored = await Promise.allSettled([restore(admin), restore(reviewer)]);
  expect(restored.filter(entry => entry.status === "fulfilled" && entry.value)).toHaveLength(1);
  expect(await independent.product.findUnique({ where: { id: product.id } })).toMatchObject({ inventoryCount: 6, reservedCount: 2 });
  expect(await independent.returnRestock.count({ where: { returnItemId: returnItem.id } })).toBe(1);
  expect(await review("RESOLVE")).toBe(true);
});

it("keeps damaged items out of available stock after inspection", async () => {
  const { requestReturn, reviewReturn, inspectReturnItem, restockReturnItem } = await import("./returns");
  const { order, item, product } = await returnFixture();
  await fixture.client.order.update({ where: { id: order.id }, data: { fulfillmentStatus: "DELIVERED" } });
  const request = await requestReturn({ orderId: order.id, access: { customerId: customer }, key: randomUUID(),
    reason: "DAMAGED", items: [{ itemId: item.id, quantity: 1 }] });
  const id = request!.id;
  for (const stage of ["APPROVE", "AWAIT_RETURN", "RECEIVE"] as const) {
    expect(await reviewReturn({ id, actor: admin, stage, reason: "Fixture workflow" }, fixtureFreshVerification)).toBe(true);
  }
  const row = await independent.returnItem.findFirstOrThrow({ where: { returnId: id } });
  expect(await inspectReturnItem({ id, itemId: row.id, actor: admin, received: 1, disposition: "DAMAGED", reason: "Damage visible" }, fixtureFreshVerification)).toBe(true);
  expect(await reviewReturn({ id, actor: admin, stage: "COMPLETE_INSPECTION", reason: "Fixture inspected" }, fixtureFreshVerification)).toBe(true);
  expect(await restockReturnItem({ id, itemId: row.id, actor: admin, reason: "Invalid stock disposition" }, fixtureFreshVerification)).toBe(false);
  expect(await independent.product.findUnique({ where: { id: product.id } })).toMatchObject({ inventoryCount: 5, reservedCount: 2 });
});

it("records a guarded shipment and blocks conflicting or exceptional changes", async () => {
  const { recordFulfillment } = await import("./fulfillment");
  const { order } = await orderFixture();
  const move = (status: Parameters<typeof recordFulfillment>[0]["status"], actor = admin) =>
    recordFulfillment({ orderId: order.id, actor, status, carrier: "UPS", tracking: "TEST1234", note: "Private dispatch fixture" }, fixtureFreshVerification);
  expect(await move("PROCESSING", customer)).toBe(false);
  expect(await move("SHIPPED")).toBe(false);
  expect(await move("PROCESSING")).toBe(true);
  expect(await move("READY_TO_SHIP")).toBe(true);
  const results = await Promise.allSettled([move("SHIPPED"), move("SHIPPED", reviewer)]);
  expect(results.some(result => result.status === "fulfilled" && result.value)).toBe(true);
  expect(await independent.fulfillmentEvent.count({ where: { orderId: order.id, status: "SHIPPED" } })).toBe(1);
  expect(await independent.order.findUnique({ where: { id: order.id } })).toMatchObject({
    paymentStatus: "PAID", trackingNumber: "TEST1234", trackingCarrier: "UPS",
  });
  expect(await move("DELIVERED")).toBe(true);
  expect(await independent.order.findUnique({ where: { id: order.id } })).toHaveProperty("deliveredAt", expect.any(Date));
  const unpaid = await orderFixture();
  await fixture.client.order.update({ where: { id: unpaid.order.id }, data: { paymentStatus: "PENDING" } });
  expect(await recordFulfillment({ orderId: unpaid.order.id, actor: admin, status: "PROCESSING" }, fixtureFreshVerification)).toBe(false);
  const exceptional = await orderFixture();
  await fixture.client.paymentReconciliation.create({ data: { paymentIntentId: exceptional.intent.id, eventId: "fixture",
    reason: "AMOUNT_MISMATCH", currency: "usd", receivedAmount: 200 } });
  expect(await recordFulfillment({ orderId: exceptional.order.id, actor: admin, status: "PROCESSING" }, fixtureFreshVerification)).toBe(false);
});

it("acknowledges immutable evidence without marking funds corrected and requires independent review", async () => {
  const { reviewReconciliation } = await import("./reconciliation-review");
  const { order, intent } = await orderFixture();
  const attempt = await fixture.client.checkoutAttempt.findUniqueOrThrow({ where: { paymentIntentId: intent.id } });
  const original = await fixture.client.paymentReconciliation.create({ data: { paymentIntentId: intent.id,
    attemptId: attempt.id, eventId: "evidence_fixture", reason: "AMOUNT_MISMATCH", currency: "usd", receivedAmount: 200 } });
  const decide = (decision: Parameters<typeof reviewReconciliation>[0]["decision"], actor = admin) => reviewReconciliation({
    actor, kind: "PAYMENT", evidenceId: intent.id, decision, note: "Synthetic provider review",
  }, fixtureFreshVerification);
  expect(await decide("ACKNOWLEDGED", customer)).toBe(false);
  expect(await decide("RESOLVED")).toBe(false);
  expect(await decide("ACKNOWLEDGED")).toBe(true);
  expect(await decide("INVESTIGATING")).toBe(true);
  fixture.provider.paymentIntents.retrieve.mockResolvedValueOnce({ ...intent, amount_received: 200 });
  expect(await decide("APPROVED")).toBe(false);
  fixture.provider.paymentIntents.retrieve.mockResolvedValue({ ...intent, metadata: { checkoutAttemptId: attempt.id } });
  expect(await decide("APPROVED")).toBe(true);
  expect(await decide("RESOLVED")).toBe(false);
  expect(await decide("RESOLVED", reviewer)).toBe(true);
  expect(await independent.order.findUnique({ where: { id: order.id } })).toMatchObject({ totalAmount: order.totalAmount });
  expect(await independent.paymentReconciliation.findUnique({ where: { paymentIntentId: intent.id } })).toEqual(original);
});

it("protects scheduled maintenance, leases concurrent work and recovers a failed run", async () => {
  const { GET, POST } = await import("@/app/api/internal/commerce/maintenance/route");
  const token = randomUUID();
  vi.stubEnv("SHOP_OPERATIONS_TOKEN", token);
  const endpoint = "http://127.0.0.1/api/internal/commerce/maintenance";
  const request = () => new Request(endpoint, { headers: { authorization: `Bearer ${token}` } });
  expect((await POST(new Request(endpoint))).status).toBe(404);
  expect((await GET(request())).status).toBe(503);
  let release!: () => void;
  const deferred = new Promise<void>(resolve => { release = resolve; });
  fixture.cleanup.mockImplementationOnce(async () => { await deferred; return []; });
  const first = POST(request());
  try {
    await expect.poll(() => fixture.cleanup.mock.calls.length).toBe(1);
    const concurrent = await POST(request());
    expect(await concurrent.json()).toMatchObject({ status: "BUSY" });
  } finally { release(); }
  expect(await (await first).json()).toMatchObject({ status: "COMPLETED" });
  expect((await GET(request())).status).toBe(200);
  fixture.cleanup.mockRejectedValueOnce(new Error("private-test-error-data"));
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect((await POST(request())).status).toBe(503);
    expect(JSON.stringify(log.mock.calls)).not.toContain("private-test-error-data");
  } finally { log.mockRestore(); }
  fixture.cleanup.mockResolvedValueOnce([]);
  expect(await (await POST(request())).json()).toMatchObject({ status: "COMPLETED" });
  expect(await independent.operationalHeartbeat.findUnique({ where: { job: "commerce" } }))
    .toMatchObject({ result: "COMPLETED", lease: null, succeededAt: expect.any(Date) });
});

it("requires current owner credentials, provisions forced staff activation and prevents role escalation", async () => {
  const bcrypt = (await import("bcryptjs")).default;
  const { changeStaff, changeOwnStaffPassword } = await import("./staff-accounts");
  const { staffAllowed } = await import("./staff-permissions");
  const secret = randomUUID();
  const owner = await fixture.client.user.create({ data: { email: `owner-${randomUUID()}@example.test`, role: "ADMIN",
    staffRole: "OWNER", passwordHash: await bcrypt.hash(secret, 4) } });
  const actor = { userId: owner.id, version: 0 };
  const email = `analyst-${randomUUID()}@example.test`;
  const initial = randomUUID();
  const input = { operation: "CREATE", email, role: "ANALYST", name: "Synthetic analyst", temporaryPassword: initial };
  expect(await changeStaff(actor, "incorrect", input, fixtureFreshVerification)).toBe(false);
  expect(await changeStaff({ userId: customer, version: 0 }, secret, input, fixtureFreshVerification)).toBe(false);
  expect(await changeStaff(actor, secret, input, fixtureFreshVerification)).toBe(true);
  const staff = await independent.user.findUniqueOrThrow({ where: { email } });
  expect(await staffAllowed(independent, staff.id, "finance.read")).toBe(false);
  const next = randomUUID();
  expect(await changeOwnStaffPassword({ userId: staff.id, version: 0 }, initial, next, fixtureFreshVerification)).toBe(true);
  expect(await staffAllowed(independent, staff.id, "finance.read")).toBe(true);
  expect(await staffAllowed(independent, staff.id, "customers.read")).toBe(false);
  expect(await changeStaff({ userId: staff.id, version: 1 }, next, { operation: "ROLE", id: staff.id, role: "OWNER" }, fixtureFreshVerification)).toBe(false);
  expect(await changeStaff(actor, secret, { operation: "DISABLE", id: owner.id }, fixtureFreshVerification)).toBe(false);
  expect(await changeStaff(actor, secret, { operation: "DISABLE", id: staff.id }, fixtureFreshVerification)).toBe(true);
  expect(await staffAllowed(independent, staff.id, "finance.read")).toBe(false);
  expect(await independent.user.findUnique({ where: { id: staff.id } })).toMatchObject({ staffVersion: 2 });
  expect(await independent.auditLog.count({ where: { targetId: staff.id, action: { startsWith: "STAFF_" } } })).toBe(3);
});

it("prevents concurrent mutual owner deactivation", async () => {
  const bcrypt = (await import("bcryptjs")).default;
  const { changeStaff } = await import("./staff-accounts");
  const secret = randomUUID();
  const passwordHash = await bcrypt.hash(secret, 4);
  const [left, right] = await Promise.all(Array.from({ length: 2 }, () => independent.user.create({ data: {
    email: `owner-race-${randomUUID()}@example.test`, role: "ADMIN", staffRole: "OWNER", passwordHash,
  } })));
  const outcomes = await Promise.allSettled([
    changeStaff({ userId: left.id, version: 0 }, secret, { operation: "DISABLE", id: right.id }, fixtureFreshVerification),
    changeStaff({ userId: right.id, version: 0 }, secret, { operation: "DISABLE", id: left.id }, fixtureFreshVerification),
  ]);
  expect(outcomes.filter(item => item.status === "fulfilled" && item.value)).toHaveLength(1);
  expect(await independent.user.count({ where: { id: { in: [left.id, right.id] }, staffDisabledAt: null } })).toBe(1);
});

it("keeps demo refund approval independent of the requester", async () => {
  const { order } = await orderFixture();
  await fixture.client.order.update({ where: { id: order.id }, data: { orderNumber: `DEMO-TEST-${randomUUID()}`, paymentIntentId: null } });
  vi.stubEnv("SHOP_ENV", "commercial-demo");
  vi.stubEnv("SHOP_DISABLE_PAYMENTS", "1");
  vi.stubEnv("VERCEL_ENV", "");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://127.0.0.1:3100");
  vi.stubEnv("DATABASE_URL", "file:./commercial-demo.db");
  const draft = await requested(order.id, admin, 100);
  expect(draft?.source).toBe("DEMO");
  expect(await approveRefund(draft!.id, admin, fixtureFreshVerification)).toBeNull();
  expect(await approveRefund(draft!.id, reviewer, fixtureFreshVerification)).toMatchObject({ status: "SUCCEEDED", source: "DEMO" });
});

it("separates captured sales and recorded refunds by period with accurate product and category totals", async () => {
  const { merchantAnalytics } = await import("./merchant-analytics");
  const { reportingPeriod } = await import("./reporting-period");
  const now = new Date("2025-01-15T12:00:00Z");
  const { order, item, product } = await returnFixture();
  const category = await fixture.client.category.create({ data: { name: "Fixture category", slug: `report-${randomUUID()}` } });
  await fixture.client.product.update({ where: { id: product.id }, data: { categoryId: category.id } });
  await fixture.client.order.update({ where: { id: order.id }, data: { createdAt: now } });
  await fixture.client.order.create({ data: { createdAt: now, customerEmail: "fixture@example.test", totalAmount: 5000 } });
  await fixture.client.refund.create({ data: { orderId: order.id, paymentIntentId: order.paymentIntentId, providerRefundId: `re_${randomUUID()}`,
    chargeId: `ch_${randomUUID()}`, source: "STRIPE", status: "SUCCEEDED", reason: "EXTERNAL",
    amount: 300, currency: "usd", requestKey: randomUUID(), confirmedAt: now, createdAt: now } });
  const report = await merchantAnalytics(reportingPeriod({ period: "today" }, now)!);
  expect(report.metrics).toMatchObject({ orders: 2, paid: 1 });
  expect(report.totals).toEqual([{ currency: "usd", gross: 1200n, paid: 1, refunded: 300n, net: 900n, average: 1200n, discount: 0n, taxable: 0n,
    shipping: 0n, cgst: 0n, sgst: 0n, utgst: 0n, igst: 0n, creditNotes: 0n }]);
  expect(report.categories[0]?.name).toBe(category.name);
  expect(Number(report.categories[0]?.units)).toBe(item.quantity);
  expect(Number(report.categories[0]?.amount)).toBe(item.priceAtPurchase * item.quantity);
  const empty = await merchantAnalytics(reportingPeriod({ period: "custom", start: "2025-01-13", end: "2025-01-14" }, now)!);
  expect(empty.metrics).toMatchObject({ orders: 0, paid: 0 });
  expect(empty.totals).toEqual([]);
});

it("imports validated catalog rows once and preserves reserved and available stock during updates", async () => {
  const { catalogColumns, importCatalog, previewCatalog } = await import("./catalog-import");
  const { encodeCsv } = await import("./csv");
  const sku = `TEST-${randomUUID()}`;
  const slug = `listing-${randomUUID()}`;
  const csv = (stock: string, title = "Fixture import") => encodeCsv([catalogColumns,
    [sku, slug, title, 'Fixture with "quotes", commas.', 1750, stock, "", "/demo/kettle.webp", true]]);
  expect((await importCatalog(csv("8"), "create", customer, fixtureFreshVerification)).count).toBe(0);
  expect((await previewCatalog(csv("8"), "create")).errors).toEqual([]);
  expect((await importCatalog(csv("8"), "create", admin, fixtureFreshVerification)).count).toBe(1);
  expect((await importCatalog(csv("8"), "create", admin, fixtureFreshVerification)).errors[0]).toMatch(/already exists/);
  expect((await importCatalog(csv("9"), "update", admin, fixtureFreshVerification)).errors[0]).toMatch(/stock differs/);
  const listing = await independent.product.findUniqueOrThrow({ where: { slug } });
  await fixture.client.product.update({ where: { id: listing.id }, data: { inventoryCount: 6, reservedCount: 2 } });
  expect((await importCatalog(csv("", "Updated fixture"), "update", admin, fixtureFreshVerification)).count).toBe(1);
  expect(await independent.product.findUnique({ where: { slug } })).toMatchObject({ title: "Updated fixture", inventoryCount: 6, reservedCount: 2 });
  expect(await independent.inventoryMovement.count({ where: { productId: listing.id, type: "INITIAL", availableDelta: 8 } })).toBe(1);
});

it("guards concurrent staff stock corrections and applies the per-product low-stock threshold", async () => {
  const { updateOnHandStock } = await import("./admin-stock");
  const { lowStockWhere } = await import("./inventory-queries");
  const { product } = await returnFixture();
  const results = await Promise.allSettled([
    updateOnHandStock(product.id, 5, admin, "Fixture count one", fixtureFreshVerification, 7),
    updateOnHandStock(product.id, 6, reviewer, "Fixture count two", fixtureFreshVerification, 7),
  ]);
  expect(results.filter(result => result.status === "fulfilled" && result.value)).toHaveLength(1);
  const changed = await independent.product.findUniqueOrThrow({ where: { id: product.id } });
  expect(changed.reservedCount).toBe(2);
  expect(await independent.inventoryMovement.count({ where: { productId: product.id, type: "ADJUSTMENT" } })).toBe(1);
  await fixture.client.product.update({ where: { id: product.id }, data: { lowStockThreshold: 1 } });
  expect(await independent.product.count({ where: { ...lowStockWhere(), id: product.id } })).toBe(0);
  await fixture.client.product.update({ where: { id: product.id }, data: { lowStockThreshold: 10 } });
  // The threshold predicate uses the active connector's field reference.
  expect(await fixture.client.product.count({ where: { ...lowStockWhere(), id: product.id } })).toBe(1);
});

it("segments customers by captured orders and excludes pending refunds, guest email matches and private account fields", async () => {
  const { merchantCustomers, merchantCustomer } = await import("./merchant-customers");
  const prefix = `directory-${randomUUID()}`;
  const person = await fixture.client.user.create({ data: {
    email: `${prefix}@example.test`, name: "Directory fixture", passwordHash: "private-hash-fixture", emailVerifiedAt: new Date(),
  } });
  const { order } = await orderFixture();
  const second = await orderFixture(800);
  await fixture.client.order.updateMany({ where: { id: { in: [order.id, second.order.id] } }, data: { userId: person.id } });
  await fixture.client.order.createMany({ data: [
    { userId: person.id, customerEmail: person.email, paymentStatus: "PAID", totalAmount: 50000 },
    { customerEmail: person.email, paymentStatus: "PENDING", totalAmount: 100000 },
  ] });
  const refunds = [
    { status: "SUCCEEDED", amount: 125, source: "SHOP", confirmedAt: new Date() },
    { status: "PENDING", amount: 365, source: "SHOP" },
    { status: "SUCCEEDED", amount: 700, source: "DEMO", confirmedAt: new Date() },
  ];
  await fixture.client.refund.createMany({ data: refunds.map(refund => ({
    ...refund, currency: "usd", reason: "CUSTOMER_REQUEST", orderId: order.id, requestKey: randomUUID(),
    ...(refund.source === "SHOP" ? { paymentIntentId: order.paymentIntentId,
      providerRefundId: refund.status === "SUCCEEDED" ? `re_${randomUUID()}` : null,
      chargeId: refund.status === "SUCCEEDED" ? `ch_${randomUUID()}` : null } : {}),
  })) });
  await fixture.client.returnRequest.create({ data: { orderId: order.id, requestKey: randomUUID(), reason: "DAMAGED" } });
  const result = await merchantCustomers({ query: prefix, segment: "returning" });
  expect(result.customers).toHaveLength(1);
  expect(result.customers[0]).toMatchObject({ id: person.id, orderCount: 3 });
  expect(result.customers[0]).not.toHaveProperty("passwordHash");
  expect(result.customers[0].totals.map(row => [String(row.gross), String(row.refunded), String(row.paid)])).toEqual([["2000", "125", "2"]]);
  expect((await merchantCustomers({ query: prefix, segment: "frequent" })).customers).toHaveLength(0);
  expect((await merchantCustomers({ query: prefix, segment: "returns" })).customers).toHaveLength(1);
  expect((await merchantCustomers({ query: prefix, segment: "new" })).customers).toHaveLength(1);
  expect((await merchantCustomers({ query: "%" })).customers).toHaveLength(0);
  expect((await merchantCustomer(person.id))?.orders).toHaveLength(3);
  expect(await merchantCustomer(admin)).toBeNull();
});

it("validates store settings, applies reporting offsets and projects audit activity without private details", async () => {
  const { getPublicStore, saveMerchantSettings } = await import("./merchant-settings");
  const { merchantActivity } = await import("./merchant-activity");
  const { merchantAnalytics } = await import("./merchant-analytics");
  const { reportingPeriod } = await import("./reporting-period");
  const settings = { name: "Verified Fixture", headline: "Synthetic accessories", supportEmail: "help@example.test",
    contact: "", businessAddress: "", announcement: "", returnPolicy: "Contact support.", shippingPolicy: "US only.",
    orderNotificationPreference: true, lowStockDefault: 7, reportingOffsetMinutes: 330 };
  expect(await saveMerchantSettings(settings, customer, fixtureFreshVerification)).toBe(false);
  expect(await saveMerchantSettings({ ...settings, announcement: "<script>alert(1)</script>" }, admin, fixtureFreshVerification)).toBe(false);
  expect(await saveMerchantSettings({ ...settings, reportingOffsetMinutes: 13 }, admin, fixtureFreshVerification)).toBe(false);
  expect(await saveMerchantSettings(settings, admin, fixtureFreshVerification)).toBe(true);
  expect(await getPublicStore()).toMatchObject({ name: settings.name, returnPolicy: settings.returnPolicy });
  expect(await getPublicStore()).not.toHaveProperty("orderNotificationPreference");
  await fixture.client.auditLog.create({ data: { userId: admin, action: "STOCK_ON_HAND_UPDATED",
    targetId: "ops-fixture", details: "fixture-private-details", userEmail: "private@example.test" } });
  const activity = await merchantActivity({ group: "settings", query: "store" });
  expect(activity.entries).toHaveLength(1);
  expect(activity.entries[0]).toMatchObject({ action: "STORE_SETTINGS_UPDATED", actor: admin });
  const events = await merchantActivity({ group: "inventory", query: "ops-fixture" });
  expect(events.entries).toHaveLength(1);
  expect(events.entries[0]).not.toHaveProperty("details");
  expect(events.entries[0]).not.toHaveProperty("userEmail");
  const { order } = await orderFixture(1725);
  await fixture.client.order.update({ where: { id: order.id }, data: { createdAt: new Date("2024-12-31T20:00:00.000Z") } });
  const localDay = reportingPeriod({ period: "today" }, new Date("2025-01-01T01:00:00.000Z"), 330)!;
  expect(localDay).toMatchObject({ start: "2025-01-01", from: new Date("2024-12-31T18:30:00.000Z") });
  const report = await merchantAnalytics(localDay, settings.lowStockDefault);
  expect(report.totals[0]).toMatchObject({ gross: 1725n });
  expect(report.sales[0].day).toBe("2025-01-01");
});

it("keeps an ordinary write outside a rolling-back interactive transaction", async () => {
  const account = await fixture.client.user.create({ data: {
    email: `rollback-${randomUUID()}@example.test`, passwordHash: "unusable-isolation-fixture",
  } });
  const other = await fixture.client.user.create({ data: {
    email: `outside-${randomUUID()}@example.test`, passwordHash: "unusable-isolation-fixture",
  } });
  let entered!: () => void;
  let release!: () => void;
  const written = new Promise<void>(resolve => { entered = resolve; });
  const finish = new Promise<void>(resolve => { release = resolve; });
  const rollingBack = fixture.client.$transaction(async tx => {
    await tx.user.update({ where: { id: account.id }, data: { name: "rollback" } });
    entered();
    await finish;
    throw new Error("Roll back fixture");
  }, { isolationLevel: "Serializable" }).catch((error: unknown) => error);
  await written;
  const outside = fixture.client.user.update({ where: { id: other.id }, data: { name: "committed" } }).then(result => result);
  try {
    await Promise.race([outside, new Promise(resolve => setTimeout(resolve, 40))]);
  } finally {
    release();
  }
  expect(await rollingBack).toMatchObject({ message: "Roll back fixture" });
  await outside;
  expect((await independent.user.findUniqueOrThrow({ where: { id: account.id } })).name).toBeNull();
  expect((await independent.user.findUniqueOrThrow({ where: { id: other.id } })).name).toBe("committed");
});

if (process.env.SHOP_PHASE5C_POSTGRES_URL && process.env.SHOP_PHASE5C_POSTGRES_CLIENT) {
  it("keeps raw and generated queries on the exact mixed-case schema across PostgreSQL pool connections", async () => {
    const url = new URL(process.env.SHOP_PHASE5C_POSTGRES_URL!);
    const original = url.searchParams.get("schema")!;
    expect(original).toMatch(/^stock_[0-9a-f]+$/);
    const mixed = `${original}_MerchantA`;
    const lower = mixed.toLowerCase();
    for (const schema of [mixed, lower]) {
      await independent.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
      await independent.$executeRawUnsafe(`CREATE TABLE "${schema}".users (LIKE "${original}".users INCLUDING ALL)`);
      await independent.$executeRawUnsafe(`INSERT INTO "${schema}".users (id, email, password_hash, name, updated_at)
        VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)`, "schema-check", "isolation-fixture@example.test", "unusable-fixture", schema);
    }

    const Client = createRequire(import.meta.url)(process.env.SHOP_PHASE5C_POSTGRES_CLIENT!).PrismaClient as typeof PrismaClient;
    url.searchParams.set("schema", mixed);
    const db = new Client({ adapter: createDatabaseAdapter(url.href) });
    let entered = 0;
    let release!: () => void;
    const both = new Promise<void>(resolve => { release = resolve; });
    try {
      const query = () => db.$transaction(async tx => {
        const [raw] = await tx.$queryRaw<Array<{ name: string; schema: string; pid: number }>>`
          SELECT name, current_schema()::text AS schema, pg_backend_pid() AS pid FROM users WHERE id = 'schema-check'`;
        if (++entered === 2) release();
        await both;
        const generated = await tx.user.findUniqueOrThrow({ where: { id: "schema-check" }, select: { name: true } });
        return { raw, generated };
      }, { isolationLevel: "Serializable" });
      const results = await Promise.all([query(), query()]);
      expect(new Set(results.map(result => result.raw.pid)).size).toBe(2);
      for (const { raw, generated } of results) {
        expect(raw).toMatchObject({ name: mixed, schema: mixed });
        expect(generated).toEqual({ name: mixed });
      }
    } finally { await db.$disconnect(); }
  });
}

async function privilegedFixture(role = "OWNER") {
  const crypto = await import("node:crypto");
  const bcrypt = (await import("bcryptjs")).default;
  const security = await import("./staff-security");
  const cryptoMfa = await import("./staff-mfa-crypto");
  const { Secret, TOTP } = await import("otpauth");
  vi.stubEnv("SHOP_MFA_ACTIVE_KEY", "fixture");
  vi.stubEnv("SHOP_MFA_KEYS", JSON.stringify({ fixture: crypto.randomBytes(32).toString("base64") }));
  const password = randomUUID();
  const user = await fixture.client.user.create({ data: { email: `mfa-${randomUUID()}@example.test`,
    role: "ADMIN", staffRole: role, passwordHash: await bcrypt.hash(password, 4) } });
  const actor = { userId: user.id, version: user.staffVersion };
  const code = (seed: string, offset = 0) => new TOTP({ secret: Secret.fromBase32(seed) }).generate({
    timestamp: Date.now() + offset * 30_000,
  });
  async function paired() {
    const seed = cryptoMfa.newMfaSeed();
    await fixture.client.staffAuthenticator.create({ data: { userId: user.id,
      secret: cryptoMfa.sealSeed(seed, user.id, "authenticator"), lastStep: -1 } });
    return seed;
  }
  async function challenge() {
    const token = await security.startStaffChallenge(actor, false, "/admin/orders");
    return { token: token!, row: (await security.getStaffChallenge(token!))! };
  }
  return { actor, challenge, code, paired, password, security, cryptoMfa };
}

it("binds enrollment to activation, expires the challenge and serializes concurrent confirmation", async () => {
  const { actor, challenge, code, security, cryptoMfa } = await privilegedFixture();
  const { token, row } = await challenge();
  const activation = security.opaqueToken();
  expect(await security.readStaffSession(token)).toBeNull();
  expect(await security.beginEnrollment(row, activation, false)).toBeNull();
  await fixture.client.$transaction(tx => security.issueActivation(tx, actor, activation));
  const fresh = await challenge();
  const enrollment = await security.beginEnrollment(fresh.row, activation, false);
  expect(await security.beginEnrollment(fresh.row, activation, false)).toBeNull();
  const pending = (await security.getStaffChallenge(enrollment!))!;
  expect(pending).toMatchObject({ purpose: "ENROLL", originSessionId: null });
  expect(await independent.staffAuthenticator.findUnique({ where: { userId: actor.userId } })).toBeNull();
  const seed = cryptoMfa.openSeed(pending.pending!, actor.userId, "pending");
  await independent.staffChallenge.update({ where: { digest: pending.digest }, data: { expiresAt: new Date(0) } });
  expect(await security.confirmEnrollment(pending, code(seed))).toBeNull();
  expect(await independent.staffAuthenticator.findUnique({ where: { userId: actor.userId } })).toBeNull();
  await independent.staffChallenge.update({ where: { digest: pending.digest }, data: { expiresAt: new Date(Date.now() + 60_000) } });
  const results = await Promise.allSettled([security.confirmEnrollment(pending, code(seed)), security.confirmEnrollment(pending, code(seed))]);
  const successes = results.flatMap(result => result.status === "fulfilled" && result.value ? [result.value] : []);
  expect(successes).toHaveLength(1);
  expect(successes[0].codes).toHaveLength(10);
  expect(await security.readStaffSession(successes[0].token)).toMatchObject({ userId: actor.userId, version: 1 });
  expect(await security.getStaffChallenge(enrollment!)).toBeNull();
  expect(await independent.staffRecoveryCode.count({ where: { userId: actor.userId } })).toBe(10);
});

it("rejects cross-account, expired and replayed challenges and enforces idle and absolute expiry", async () => {
  const { actor, challenge, code, paired, security } = await privilegedFixture();
  const seed = await paired();
  const expired = await challenge();
  await independent.staffChallenge.update({ where: { digest: expired.row.digest }, data: { expiresAt: new Date(0) } });
  expect(await security.finishStaffLogin(expired.row, code(seed))).toBeNull();
  const first = await challenge();
  const second = await challenge();
  expect(await security.finishStaffLogin({ ...first.row, userId: "foreign-actor" }, code(seed))).toBeNull();
  const otp = code(seed);
  const results = await Promise.allSettled([security.finishStaffLogin(first.row, otp), security.finishStaffLogin(second.row, otp)]);
  const sessions = results.flatMap(result => result.status === "fulfilled" && result.value ? [result.value] : []);
  expect(sessions).toHaveLength(1);
  const token = sessions[0];
  const staff = (await security.readStaffSession(token))!;
  expect(staff.userId).toBe(actor.userId);
  const originalKey = process.env.SHOP_MFA_KEYS!;
  vi.stubEnv("SHOP_MFA_KEYS", JSON.stringify({ fixture: (await import("node:crypto")).randomBytes(32).toString("base64") }));
  expect(await security.readStaffSession(token)).toBeNull();
  vi.stubEnv("SHOP_MFA_KEYS", originalKey);
  await independent.staffSession.update({ where: { id: staff.sessionId }, data: { seenAt: new Date(Date.now() - 31 * 60_000) } });
  expect(await security.readStaffSession(token)).toBeNull();
  await independent.staffSession.update({ where: { id: staff.sessionId }, data: { expiresAt: new Date(0), seenAt: new Date() } });
  expect(await security.readStaffSession(token)).toBeNull();
});

it("consumes fresh authentication once at the operation boundary and rejects revoked sessions", async () => {
  const { challenge, code, paired, password, security } = await privilegedFixture();
  const seed = await paired();
  const login = await challenge();
  const token = (await security.finishStaffLogin(login.row, code(seed, -1)))!;
  const staff = (await security.readStaffSession(token))!;
  const otp = code(seed);
  const guard = security.freshStaffGuard(staff, "settings.write", "FIXTURE_CHANGE", "store", password, otp);
  const wrongSession = security.freshStaffGuard({ ...staff, sessionId: randomUUID() }, "settings.write", "FIXTURE_CHANGE", "store", password, otp);
  expect(await fixture.client.$transaction(wrongSession)).toBe(false);
  const verified = await Promise.allSettled([fixture.client.$transaction(guard), fixture.client.$transaction(guard)]);
  expect(verified.filter(result => result.status === "fulfilled" && result.value)).toHaveLength(1);
  expect(await independent.auditLog.count({ where: { userId: staff.userId, action: "STAFF_FRESH_AUTH_CONSUMED", targetId: "store" } })).toBe(1);
  await security.revokeStaffSessions(staff, staff.sessionId);
  expect(await security.readStaffSession(token)).toBeNull();
  expect(await fixture.client.$transaction(guard)).toBe(false);
});

it("consumes a recovery verifier once, revokes prior sessions and requires a replacement authenticator", async () => {
  const { actor, challenge, code, paired, security, cryptoMfa } = await privilegedFixture("FINANCE");
  const seed = await paired();
  const codeRaw = randomUUID().replaceAll("-", "");
  await fixture.client.staffRecoveryCode.createMany({ data: [
    { userId: actor.userId, digest: security.verifier("recovery", codeRaw), expiresAt: new Date(Date.now() + 60_000) },
    { userId: actor.userId, digest: security.verifier("recovery", "f".repeat(32)), expiresAt: new Date(0) },
  ] });
  const session = (await security.finishStaffLogin((await challenge()).row, code(seed)))!;
  const first = await challenge();
  const second = await challenge();
  expect(await security.beginEnrollment(first.row, "f".repeat(32), true)).toBeNull();
  const attempts = await Promise.allSettled([security.beginEnrollment(first.row, codeRaw, true), security.beginEnrollment(second.row, codeRaw, true)]);
  const successful = attempts.flatMap(result => result.status === "fulfilled" && result.value ? [result.value] : []);
  expect(successful).toHaveLength(1);
  const pending = (await security.getStaffChallenge(successful[0]))!;
  expect(pending).toMatchObject({ purpose: "RECOVERY_ENROLL", originSessionId: null });
  expect(await security.readStaffSession(successful[0], "refunds.approve")).toBeNull();
  expect(await security.readStaffSession(session)).toBeNull();
  expect(await independent.staffRecoveryCode.count({ where: { userId: actor.userId } })).toBe(0);
  const replacement = cryptoMfa.openSeed(pending.pending!, actor.userId, "pending");
  expect(replacement).not.toBe(seed);
  const activated = (await security.confirmEnrollment(pending, code(replacement)))!;
  expect(await security.readStaffSession(activated.token, "refunds.approve")).toMatchObject({ staffRole: "FINANCE" });
});

it.each(["OWNER", "MANAGER", "CATALOG", "FULFILLMENT", "SUPPORT", "FINANCE", "ANALYST"])(
  "%s requires an authenticator and keeps the existing role permission boundary", async role => {
    const { actor, challenge, paired, code, security } = await privilegedFixture(role);
    const { staffPermissions } = await import("./staff-permissions");
    const seed = await paired();
    const login = await challenge();
    expect(await security.readStaffSession(login.token)).toBeNull();
    const token = (await security.finishStaffLogin(login.row, code(seed)))!;
    expect(await security.readStaffSession(token)).toMatchObject({ staffRole: role, permissions: staffPermissions(role) });
    await independent.user.update({ where: { id: actor.userId }, data: { staffVersion: { increment: 1 } } });
    expect(await security.readStaffSession(token)).toBeNull();
  },
);

async function replacementFixture() {
  const staff = await privilegedFixture();
  const seed = await staff.paired();
  const { code, challenge, security, actor, password, cryptoMfa } = staff;
  const a = (await security.finishStaffLogin((await challenge()).row, code(seed, -1)))!;
  const sessionA = (await security.readStaffSession(a))!;
  // Session B represents a previous legitimate sign-in with this same authenticator.
  const b = security.opaqueToken();
  await independent.staffSession.create({ data: { ...actor, digest: security.verifier("session", b),
    seenAt: new Date(), expiresAt: new Date(Date.now() + 60 * 60_000) } });
  const sessionB = (await security.readStaffSession(b))!;
  const usedCode = code(seed);
  const guard = security.freshStaffGuard(sessionA, null, "AUTHENTICATOR_REPLACE", actor.userId, password, usedCode);
  const token = (await security.renewStaffFactor(sessionA, guard, true))!.token!;
  const pending = (await security.getStaffChallenge(token, a))!;
  expect(pending).toMatchObject({ purpose: "REPLACE", originSessionId: sessionA.sessionId, userId: actor.userId, version: actor.version });
  const newCode = code(cryptoMfa.openSeed(pending.pending!, actor.userId, "pending"));
  return { ...staff, a, b, sessionA, sessionB, pending, token, newCode, seed, usedCode };
}

it("binds pending replacement to session A and removes it when session B revokes A", async () => {
  const { a, b, sessionA, sessionB, pending, token, newCode, security, cryptoMfa, actor, seed } = await replacementFixture();
  expect(await security.getStaffChallenge(token, b)).toBeNull();
  expect(await security.confirmEnrollment(pending, newCode, b)).toBeNull();
  await security.revokeStaffSessions(sessionB, sessionA.sessionId);
  expect(await independent.staffChallenge.findUnique({ where: { digest: pending.digest } })).toBeNull();
  expect(await security.confirmEnrollment(pending, newCode, a)).toBeNull();
  expect(await security.readStaffSession(b)).toMatchObject({ sessionId: sessionB.sessionId });
  const factor = await independent.staffAuthenticator.findUniqueOrThrow({ where: { userId: actor.userId } });
  expect(cryptoMfa.openSeed(factor.secret, actor.userId, "authenticator")).toBe(seed);
});

it.each(["idle", "absolute"])("refuses replacement after the origin's %s expiry", async expiry => {
  const { a, sessionA, pending, token, newCode, security } = await replacementFixture();
  await independent.staffSession.update({ where: { id: sessionA.sessionId },
    data: expiry === "idle" ? { seenAt: new Date(0) } : { expiresAt: new Date(0) } });
  expect(await security.getStaffChallenge(token, a)).toBeNull();
  expect(await security.confirmEnrollment(pending, newCode, a)).toBeNull();
});

it("serializes replacement confirmation and individual revocation across competing transactions", async () => {
  const { a, b, sessionA, sessionB, pending, newCode, security, actor, cryptoMfa, seed } = await replacementFixture();
  const [confirmation] = await Promise.all([
    security.confirmEnrollment(pending, newCode, a),
    security.revokeStaffSessions(sessionB, sessionA.sessionId),
  ]);
  const factor = await independent.staffAuthenticator.findUniqueOrThrow({ where: { userId: actor.userId } });
  const retained = cryptoMfa.openSeed(factor.secret, actor.userId, "authenticator");
  expect(await independent.staffChallenge.findUnique({ where: { digest: pending.digest } })).toBeNull();
  expect(await security.readStaffSession(a)).toBeNull();
  if (confirmation) {
    expect(retained).not.toBe(seed);
    expect(await security.readStaffSession(confirmation.token)).toMatchObject({ userId: actor.userId, version: actor.version + 1 });
    expect(await security.readStaffSession(b)).toBeNull();
  } else {
    expect(retained).toBe(seed);
    expect(await security.readStaffSession(b)).toMatchObject({ sessionId: sessionB.sessionId });
  }
});

it("cancels pending challenges when signing out everywhere", async () => {
  const { a, b, sessionB, pending, newCode, actor, security, challenge } = await replacementFixture();
  const login = await challenge();
  await security.revokeStaffSessions(sessionB);
  expect(await independent.staffChallenge.count({ where: { userId: actor.userId } })).toBe(0);
  expect(await security.finishStaffLogin(login.row, "123456")).toBeNull();
  expect(await security.confirmEnrollment(pending, newCode, a)).toBeNull();
  expect(await security.readStaffSession(a)).toBeNull();
  expect(await security.readStaffSession(b)).toBeNull();
});

it("revokes the presented session and challenge during MFA key failure without affecting session B", async () => {
  const { a, b, sessionA, sessionB, pending, newCode, security, challenge } = await replacementFixture();
  const login = await challenge();
  const originalKey = process.env.SHOP_MFA_KEYS!;
  vi.stubEnv("SHOP_MFA_KEYS", "invalid-fixture");
  expect(await security.readStaffSession(a)).toBeNull();
  await security.revokePresentedStaffSession(a, login.token);
  vi.stubEnv("SHOP_MFA_KEYS", originalKey);
  expect(await independent.staffSession.findUnique({ where: { id: sessionA.sessionId } }))
    .toMatchObject({ revokedAt: expect.any(Date) });
  expect(await security.getStaffChallenge(login.token)).toBeNull();
  expect(await security.confirmEnrollment(pending, newCode, a)).toBeNull();
  expect(await security.readStaffSession(a)).toBeNull();
  expect(await security.readStaffSession(b)).toMatchObject({ sessionId: sessionB.sessionId });
});

it("denies inventory and refund writes when revocation commits after request authentication", async () => {
  const { a, sessionA, sessionB, security } = await replacementFixture();
  const { updateOnHandStock } = await import("./admin-stock");
  const product = await fixture.client.product.create({ data: { title: "Boundary fixture", slug: randomUUID(),
    description: "Synthetic", priceInCents: 100, inventoryCount: 3, imageUrl: "/demo/mat.webp" } });
  const { order } = await orderFixture();
  let proceed!: () => void;
  const waitForRevocation = new Promise<void>(resolve => { proceed = resolve; });
  const stockGuard = security.staffMutationGuard(sessionA, "inventory.write");
  const refundGuard = security.staffMutationGuard(sessionA, "refunds.request");
  // An authenticated request is suspended before reaching the transaction boundary.
  const request = (async () => {
    await waitForRevocation;
    return [
      await updateOnHandStock(product.id, 4, sessionA.userId, "Fixture inventory adjustment", stockGuard, 3),
      await requestRefund({ orderId: order.id, actor: sessionA.userId, amount: 100,
        reason: "CUSTOMER_REQUEST", key: randomUUID() }, refundGuard),
    ];
  })();
  try {
    expect(await security.readStaffSession(a)).not.toBeNull();
    await security.revokeStaffSessions(sessionB, sessionA.sessionId);
  } finally {
    proceed();
  }
  expect(await request).toEqual([false, null]);
  expect(await independent.product.findUnique({ where: { id: product.id } })).toMatchObject({ inventoryCount: 3 });
  expect(await independent.refund.count({ where: { orderId: order.id } })).toBe(0);
  expect(await updateOnHandStock(product.id, 4, sessionB.userId, "Fixture inventory adjustment",
    security.staffMutationGuard(sessionB, "inventory.write"), 3)).toBe(true);
});

it("rotates authenticator ciphertext and regenerates recovery codes while preserving the permission boundary", async () => {
  const { actor, challenge, paired, code, password, security } = await privilegedFixture();
  const seed = await paired();
  const original = (await import("node:crypto")).randomBytes(16).toString("hex");
  const oldDigest = security.verifier("recovery", original);
  await independent.staffRecoveryCode.create({ data: { userId: actor.userId, digest: oldDigest, expiresAt: new Date(Date.now() + 60_000) } });
  const keys = JSON.parse(process.env.SHOP_MFA_KEYS!);
  const nextKey = (await import("node:crypto")).randomBytes(32).toString("base64");
  vi.stubEnv("SHOP_MFA_ACTIVE_KEY", "next");
  vi.stubEnv("SHOP_MFA_KEYS", JSON.stringify({ ...keys, next: nextKey }));
  const token = (await security.finishStaffLogin((await challenge()).row, code(seed, -1)))!;
  expect((await independent.staffAuthenticator.findUniqueOrThrow({ where: { userId: actor.userId } })).secret).toMatch(/^v1\.next\./);
  vi.stubEnv("SHOP_MFA_KEYS", JSON.stringify({ next: nextKey }));
  const staff = (await security.readStaffSession(token))!;
  const guard = security.freshStaffGuard(staff, null, "RECOVERY_CODES_RENEW", actor.userId, password, code(seed));
  expect((await security.renewStaffFactor(staff, guard, false))?.codes).toHaveLength(10);
  expect(await independent.staffRecoveryCode.findUnique({ where: { digest: oldDigest } })).toBeNull();
  expect(await security.beginEnrollment((await challenge()).row, original, true)).toBeNull();
  expect(await independent.staffRecoveryCode.count({ where: { userId: actor.userId } })).toBe(10);
});

it("rejects refund approval with a valid separate staff session and invalid fresh credentials", async () => {
  const { b, sessionB, security, password, usedCode } = await replacementFixture();
  const { order } = await orderFixture();
  const refund = await requested(order.id, admin, 100);
  expect(await security.readStaffSession(b, "refunds.approve")).not.toBeNull();
  const guard = security.freshStaffGuard(sessionB, "refunds.approve", "REFUND_APPROVAL", refund!.id, password, usedCode);
  // Replacement initiation already used this time step.
  expect(await approveRefund(refund!.id, sessionB.userId, guard)).toBeNull();
  expect(await independent.refund.findUnique({ where: { id: refund!.id } })).toMatchObject({ status: "REQUESTED", approvedBy: null });
});

it("requires an explicit trusted operator reset for enrolled owner recovery", async () => {
  const { challenge, paired, code, security, actor } = await privilegedFixture();
  const { authorizeStaff } = createRequire(import.meta.url)("../../scripts/staff-activation.cjs");
  const seed = await paired();
  const token = (await security.finishStaffLogin((await challenge()).row, code(seed)))!;
  const owner = await independent.user.findUniqueOrThrow({ where: { id: actor.userId } });
  await expect(authorizeStaff(independent, owner)).rejects.toThrow("Staff already enrolled");
  expect(await security.readStaffSession(token)).not.toBeNull();
  const replacement = await authorizeStaff(independent, owner, true);
  expect(await security.readStaffSession(token)).toBeNull();
  expect(await independent.staffAuthenticator.findUnique({ where: { userId: actor.userId } })).toBeNull();
  const recovery = (await security.startStaffChallenge({ ...actor, version: actor.version + 1 }, false, "/admin"))!;
  const pending = await security.beginEnrollment((await security.getStaffChallenge(recovery))!, replacement, false);
  expect(await security.getStaffChallenge(pending!)).toMatchObject({ purpose: "ENROLL", originSessionId: null });
});

it("quotes a serviceable INR basket, invalidates the quote on rate or shipping changes, and rejects mixed money", async () => {
  const { priceCheckout, publicCheckoutQuote } = await import("./checkout-pricing");
  const db = fixture.client;
  const offer = await indianOffer();
  try {
    const { product, destination, config } = offer;
    const quote = () => priceCheckout(db, { items: [{ productId: product.id, quantity: 2 }], destination });
    const first = await quote();
    expect(publicCheckoutQuote(first)).toMatchObject({ currency: "inr", shipping: 0, tax: 1000, total: 21000 });
    await expect(priceCheckout(db, { items: [{ productId: product.id, quantity: 1 }], destination: { ...destination, state: "29" } }))
      .rejects.toThrow("Delivery is unavailable");
    const usd = await db.product.create({ data: { slug: randomUUID(), title: "USD", description: "Fixture",
      imageUrl: "/demo/image-unavailable.webp", priceInCents: 1000, inventoryCount: 5 } });
    await expect(priceCheckout(db, { items: [{ productId: product.id, quantity: 1 }, { productId: usd.id, quantity: 1 }] }))
      .rejects.toThrow("one supported currency");
    const coupon = await db.coupon.create({ data: { code: randomUUID().toUpperCase(), currency: "usd",
      discountType: "FIXED", discountValue: 200 } });
    await expect(priceCheckout(db, { items: [{ productId: product.id, quantity: 1 }], destination, couponCode: coupon.code }))
      .rejects.toThrow("cart currency");
    await db.productTaxClassification.create({ data: { productId: product.id, effectiveFrom: "2026-01-01", classification: JSON.stringify({
      hsn: "0000", treatment: "TAXABLE", rateBps: 1200, effectiveFrom: "2026-01-01", authority: "Synthetic second rate",
    }) } });
    const changed = await quote();
    expect(changed.snapshot.tax).toBe(2400);
    expect(changed.quoteHash).not.toBe(first.quoteHash);
    config.shipping.zones[0].estimatedDays = [4, 5];
    await db.indianCommerceSettings.update({ where: { id: "store" }, data: {
      configuration: JSON.stringify(config), revision: { increment: 1 },
    } });
    expect((await quote()).quoteHash).not.toBe(changed.quoteHash);
  } finally { await db.indianCommerceSettings.delete({ where: { id: "store" } }); }
});

async function indianOffer() {
  const db = fixture.client;
  const effectiveFrom = "2025-01-01";
  const config = { merchant: { legalName: "Synthetic store", tradeName: "", registration: "REGULAR", gstin: "27AAAAA0000A1Z2",
    supplierState: "27", dispatchState: "27", registeredAddress: "1 Synthetic lane, Mumbai", dispatchAddress: "1 Synthetic lane, Mumbai",
    priceMode: "EXCLUSIVE", invoicePrefix: "SIM", eInvoice: "B2C_OUTSIDE_MANDATE" },
  shipping: { coverageReference: "Synthetic test coverage", excludedPins: [], zones: [{ name: "Mumbai fixture", state: "27", priority: 1,
    pins: ["400001"], ranges: [], price: 1000, freeAt: 10000, estimatedDays: [2, 4] }] } };
  await db.indianCommerceSettings.create({ data: { id: "store", configuration: JSON.stringify(config) } });
  const product = await db.product.create({ data: { slug: randomUUID(), title: "Synthetic INR item", description: "Original description",
    imageUrl: "/demo/image-unavailable.webp", priceInCents: 10000, currency: "inr", inventoryCount: 20,
    taxClassifications: { create: { effectiveFrom, classification: JSON.stringify({
      hsn: "0000", treatment: "TAXABLE", rateBps: 500, effectiveFrom, authority: "Synthetic test rate",
    }) } } } });
  const destination = { country: "IN", state: "27", postalCode: "400001" } as const;
  const address = await db.address.create({ data: { ...destination, userId: customer, phone: "+919876543210", name: "Fixture",
    street: "1 Synthetic lane", locality: "Fort", city: "Mumbai" } });
  return { address, product, destination, config };
}

it("captures synthetic INR stock once, issues unique immutable dispatch documents, and links a partial credit only once", async () => {
  const { completeIndiaDemoOrder } = await import("./india-demo-order");
  const { priceCheckout } = await import("./checkout-pricing");
  const { issueDispatchDocument, issueReturnCredit, parseInvoice, parseCredit } = await import("./indian-documents");
  const { stockTransaction } = await import("./stock-transaction");
  const { merchantAnalytics } = await import("./merchant-analytics");
  const { reportingPeriod } = await import("./reporting-period");
  const db = fixture.client;
  vi.stubEnv("SHOP_ENV", "india-demo");
  vi.stubEnv("SHOP_DISABLE_PAYMENTS", "1");
  vi.stubEnv("VERCEL_ENV", "");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://127.0.0.1:3101");
  vi.stubEnv("DATABASE_URL", "file:./india-demo.db");
  const offer = await indianOffer();
  try {
    const { address, product, destination } = offer;
    const items = [{ productId: product.id, quantity: 2 }];
    const quote = await priceCheckout(db, { items, destination });
    const request = { items, addressId: address.id, requestId: randomUUID(), quoteHash: quote.quoteHash };
    await expect(completeIndiaDemoOrder(request, reviewer)).rejects.toThrow("synthetic demo account");
    const [id, repeated] = await Promise.all([completeIndiaDemoOrder(request, customer), completeIndiaDemoOrder(request, customer)]);
    expect(repeated).toBe(id);
    const otherId = await completeIndiaDemoOrder({ ...request, requestId: randomUUID() }, customer);
    const [first, second] = await Promise.all([id, otherId].map(id => independent.order.findUniqueOrThrow({ where: { id }, include: { items: true } })));
    expect(first).toMatchObject({ userId: customer, paymentIntentId: null, currency: "inr", totalAmount: 21000, taxAmount: 1000 });
    expect(await independent.product.findUnique({ where: { id: product.id } })).toMatchObject({ inventoryCount: 16, reservedCount: 0 });
    await db.product.update({ where: { id: product.id }, data: { title: "Renamed after purchase", priceInCents: 20000 } });
    const now = new Date();
    const issued = await Promise.all([first, second].map(order => stockTransaction(tx => issueDispatchDocument(tx, order, admin, now), true)));
    expect(issued).toEqual([true, true]);
    const invoice = await independent.financialDocument.findUniqueOrThrow({ where: { key: `INVOICE:${first.id}` } });
    const other = await independent.financialDocument.findUniqueOrThrow({ where: { key: `INVOICE:${second.id}` } });
    expect(invoice.number).not.toBe(other.number);
    expect(invoice.number).toMatch(/^SIM\/\d{2}\/\d{8}$/);
    expect(parseInvoice(invoice.snapshot)?.lines[0]).toMatchObject({ title: "Synthetic INR item", description: "Original description", priceInCents: 10000 });
    await expect(independent.financialDocument.update({ where: { id: invoice.id }, data: { amount: 5 } })).rejects.toThrow();
    const refund = await requestRefund({ orderId: first.id, actor: admin, amount: 10500, reason: "RETURN", key: randomUUID() }, fixtureFreshVerification);
    expect(refund?.currency).toBe("inr");
    expect(await approveRefund(refund!.id, admin, fixtureFreshVerification)).toBeNull();
    expect(await approveRefund(refund!.id, reviewer, fixtureFreshVerification)).toMatchObject({ status: "SUCCEEDED" });
    const returned = await db.returnRequest.create({ data: { orderId: first.id, requestKey: randomUUID(),
      status: "INSPECTED", reason: "DAMAGED", items: { create: { orderItemId: first.items[0].id, quantity: 1, received: 1 } } } });
    const input = { returnId: returned.id, refundId: refund!.id, actorId: reviewer };
    expect(await issueReturnCredit(input, async () => false)).toBe(false);
    expect(await Promise.all([issueReturnCredit(input, fixtureFreshVerification), issueReturnCredit(input, fixtureFreshVerification)]))
      .toEqual([true, true]);
    const credit = await independent.financialDocument.findUniqueOrThrow({ where: { returnId: returned.id } });
    expect(credit).toMatchObject({ refundId: refund!.id, amount: 10500, currency: "inr" });
    expect(parseCredit(credit.snapshot)?.lines[0].values).toMatchObject({ taxable: 10000, tax: 500, cgst: 250, sgst: 250 });
    expect(await independent.inventoryMovement.count({ where: { productId: product.id, type: "RETURN" } })).toBe(0);
    const historical = await db.order.create({ data: { orderNumber: `DEMO-USD-${randomUUID()}`, currency: "usd",
      paymentStatus: "PAID", customerEmail: "fixture@example.test", totalAmount: 1200, subtotalAmount: 1200 } });
    const window = reportingPeriod({ period: "today" }, now, 330)!;
    if (!process.env.SHOP_PHASE5C_POSTGRES_URL) {
      const report = await merchantAnalytics(window);
      expect(report.totals.find(entry => entry.currency === "inr")).toMatchObject({
        gross: 42000n, taxable: 40000n, cgst: 1000n, sgst: 1000n, creditNotes: 10500n, refunded: 10500n,
      });
      expect(report.totals.find(entry => entry.currency === "usd")?.gross).toBeGreaterThanOrEqual(1200n);
    }
    const usd = await independent.order.findUniqueOrThrow({ where: { id: historical.id } });
    expect(usd.currency).toBe("usd");
  } finally { await db.indianCommerceSettings.delete({ where: { id: "store" } }); }
});

it("requires a live eligible owner session at the tax configuration mutation boundary", async () => {
  const { staffMutationGuard } = await import("./staff-security");
  const { sealSeed, newMfaSeed } = await import("./staff-mfa-crypto");
  const { saveIndianCommerce } = await import("./indian-commerce");
  const { config } = await indianOffer();
  vi.stubEnv("SHOP_MFA_ACTIVE_KEY", "fixture");
  vi.stubEnv("SHOP_MFA_KEYS", JSON.stringify({ fixture: Buffer.from(Array(32).fill(1)).toString("base64") }));
  try {
    const user = await fixture.client.user.create({ data: { email: `tax-owner-${randomUUID()}@example.test`,
      passwordHash: "unusable-tax-test-fixture", role: "ADMIN", staffRole: "OWNER" } });
    await fixture.client.staffAuthenticator.create({ data: { userId: user.id,
      secret: sealSeed(newMfaSeed(), user.id, "authenticator"), lastStep: -1 } });
    const session = await fixture.client.staffSession.create({ data: { userId: user.id, version: 0,
      digest: randomUUID(), seenAt: new Date(), expiresAt: new Date(Date.now() + 60000) } });
    const actor = { sessionId: session.id, userId: user.id, version: 0, email: user.email, name: null,
      role: user.role, staffRole: user.staffRole, permissions: ["settings.write" as const] };
    const guard = staffMutationGuard(actor, "settings.write");
    expect(await saveIndianCommerce(config, user.id, guard)).toBe(true);
    await fixture.client.staffSession.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
    expect(await saveIndianCommerce(config, user.id, guard)).toBe(false);
    expect(await independent.indianCommerceSettings.findUnique({ where: { id: "store" } })).toMatchObject({ revision: 2 });
  } finally { await fixture.client.indianCommerceSettings.delete({ where: { id: "store" } }); }
});

it("rejects INR repricing while any payment attempt remains open", async () => {
  const { saveIndianCommerce } = await import("./indian-commerce");
  const offer = await indianOffer();
  const db = fixture.client;
  await db.indianCommerceSettings.delete({ where: { id: "store" } });
  const product = await db.product.create({ data: { slug: randomUUID(), title: "Historical USD offer",
    description: "Synthetic cutover fixture", imageUrl: "/demo/image-unavailable.webp", currency: "usd", priceInCents: 1900 } });
  const attemptId = randomUUID();
  await db.checkoutAttempt.create({ data: { id: attemptId, currency: "usd", totalAmount: 1900, quoteHash: "fixture",
    snapshot: "{}", status: "OPEN" } });
  try {
    expect(await saveIndianCommerce(offer.config, admin, fixtureFreshVerification, {
      confirm: "REPRICE USD CATALOG IN INR", products: [{ id: product.id, price: 169900, compareAt: null }], disableCouponCodes: [],
    })).toBe(false);
    expect(await independent.product.findUnique({ where: { id: product.id } })).toMatchObject({ currency: "usd", priceInCents: 1900 });
    expect(await independent.checkoutAttempt.findUnique({ where: { id: attemptId } }))
      .toMatchObject({ currency: "usd", totalAmount: 1900, status: "OPEN", snapshot: "{}" });
  } finally {
    await db.checkoutAttempt.delete({ where: { id: attemptId } });
  }
});
