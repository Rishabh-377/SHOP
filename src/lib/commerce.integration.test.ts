import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";
import type Stripe from "stripe";
import { afterAll, beforeAll, afterEach, expect, it, vi } from "vitest";
import { approveRefund, claimRefundExecution, reconcileRefund, requestRefund } from "./refunds";
import { executeRefund, processRefundEvent } from "./stripe-refunds";

const fixture = vi.hoisted(() => ({
  client: null as unknown as PrismaClient,
  provider: { paymentIntents: { retrieve: vi.fn() }, refunds: { retrieve: vi.fn(), list: vi.fn(), create: vi.fn() } },
}));
vi.mock("./prisma", () => ({ get prisma() { return fixture.client; } }));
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
    execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "db", "push", "--skip-generate"], {
      env: { ...process.env, DATABASE_URL: target }, stdio: ["ignore", "ignore", "inherit"],
    });
  }
  fixture.client = new Client({ datasourceUrl: target });
  independent = new Client({ datasourceUrl: target });
  const identities = await Promise.all(["ADMIN", "ADMIN", "CUSTOMER"].map(role => fixture.client.user.create({
    data: { email: `commerce-${randomUUID()}@example.test`, passwordHash: "unusable-test-fixture", role },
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
  requestRefund({ orderId, actor, amount, reason: "CUSTOMER_REQUEST", key });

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
});

it("serializes competing commitments and requires a second administrator", async () => {
  const { order } = await orderFixture();
  const outcomes = await Promise.allSettled([requested(order.id, admin, 800), requested(order.id, reviewer, 800)]);
  const accepted = outcomes.flatMap(result => result.status === "fulfilled" && result.value ? [result.value] : []);
  expect(accepted).toHaveLength(1);
  const refund = accepted[0];
  expect(await approveRefund(refund.id, refund.requestedBy!)).toBeNull();
  expect(await approveRefund(refund.id, customer)).toBeNull();
  const approved = await approveRefund(refund.id, refund.requestedBy === admin ? reviewer : admin);
  expect(approved?.status).toBe("PENDING");
  const leases = await Promise.allSettled([claimRefundExecution(refund.id, new Date()), claimRefundExecution(refund.id, new Date())]);
  expect(leases.filter(entry => entry.status === "fulfilled" && entry.value)).toHaveLength(1);
});

it("reconciles full refunds once and keeps the original purchase and stock separate", async () => {
  const { order, intent } = await orderFixture();
  const refund = await requested(order.id, admin, order.totalAmount);
  await approveRefund(refund!.id, reviewer);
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
  await approveRefund(refund!.id, reviewer);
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
  await approveRefund(refund!.id, reviewer);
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
