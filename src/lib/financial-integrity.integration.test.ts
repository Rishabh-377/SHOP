import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { createProduct, updateProductDetails, toggleProductActive } from "@/app/admin/actions";
import { setBulkProductStatus } from "@/app/admin/products/inventory-actions";
import { saveCoupon } from "@/app/admin/catalog-actions";
import { createDatabaseAdapter } from "../../scripts/prisma-adapter.cjs";
import { newMfaSeed, sealSeed } from "./staff-mfa-crypto";
import { saveIndianCommerce } from "./indian-commerce";
import { priceCheckout } from "./checkout-pricing";
import { financialSummary } from "./financial-summary";
import { merchantCustomer } from "./merchant-customers";
import { refundLedgerEvidence } from "./financial-evidence";
import { catalogColumns, importCatalog } from "./catalog-import";
import { encodeCsv } from "./csv";
import { requestRefund } from "./refunds";
import { catalogPriceLimit, maxMinor } from "./money";

const fixture = vi.hoisted(() => ({ db: null as unknown as PrismaClient, staff: null as unknown }));
vi.mock("./prisma", () => ({ get prisma() { return fixture.db; } }));
vi.mock("./auth", () => ({ getCurrentAdmin: async () => fixture.staff }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(path); } }));

const scratch = mkdtempSync(join(tmpdir(), "shop-finance-"));
let second: PrismaClient;
let actor: string;
const pg = process.env.SHOP_PHASE5C_POSTGRES_URL;
const address = { country: "IN" as const, state: "27" as const, postalCode: "400001" };
function settings() {
  return {
    merchant: { legalName: "Fixture business", tradeName: "", registration: "REGULAR", gstin: "27AAAAA0000A1Z2",
      supplierState: "27", dispatchState: "27", registeredAddress: "Synthetic Mumbai fixture", dispatchAddress: "Synthetic Mumbai fixture",
      priceMode: "EXCLUSIVE", invoicePrefix: "SIM", eInvoice: "B2C_OUTSIDE_MANDATE" },
    shipping: { coverageReference: "Synthetic coverage", excludedPins: [], zones: [{
      name: "Mumbai fixture", state: "27", priority: 1, pins: ["400001"], ranges: [], price: 0, freeAt: null, estimatedDays: [2, 4],
    }] },
  };
}
beforeAll(async () => {
  const url = pg && new URL(pg);
  if (url) url.searchParams.set("schema", `finance_${randomUUID().replaceAll("-", "")}`);
  const target = url ? url.href : `file:${join(scratch, "finance.db")}`;
  if (!pg) writeFileSync(join(scratch, "finance.db"), "", { flag: "wx" });
  const Client = pg && process.env.SHOP_PHASE5C_POSTGRES_CLIENT ?
    createRequire(import.meta.url)(process.env.SHOP_PHASE5C_POSTGRES_CLIENT).PrismaClient as typeof PrismaClient : PrismaClient;
  execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "db", "push", "--config",
    pg ? "prisma.postgresql.config.ts" : "prisma7.config.ts"], { env: { ...process.env, DATABASE_URL: target }, stdio: ["ignore", "ignore", "inherit"] });
  fixture.db = new Client({ adapter: createDatabaseAdapter(target) });
  second = new Client({ adapter: createDatabaseAdapter(target) });
  vi.stubEnv("SHOP_MFA_ACTIVE_KEY", "fixture");
  vi.stubEnv("SHOP_MFA_KEYS", JSON.stringify({ fixture: Buffer.alloc(32, 1).toString("base64") }));
  const owner = await fixture.db.user.create({ data: { role: "ADMIN", staffRole: "OWNER",
    email: "finance-owner@example.test", passwordHash: "unusable-finance-fixture" } });
  actor = owner.id;
  await fixture.db.staffAuthenticator.create({ data: { userId: actor, secret: sealSeed(newMfaSeed(), actor, "authenticator"), lastStep: -1 } });
  const session = await fixture.db.staffSession.create({ data: {
    userId: actor, digest: randomUUID(), version: 0, seenAt: new Date(), expiresAt: new Date(Date.now() + 600_000),
  } });
  fixture.staff = { userId: actor, version: 0, sessionId: session.id };
}, 30_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  await second?.$disconnect();
  await fixture.db?.$disconnect();
  rmSync(scratch, { recursive: true, force: true });
});

function form(data: Record<string, string>) {
  const result = new FormData();
  for (const [name, value] of Object.entries(data)) result.set(name, value);
  return result;
}

function product(priceInCents: number, currency = "usd", isActive = true) {
  return fixture.db.product.create({ data: { slug: randomUUID(), title: "Fixture book", sku: `FIXTURE-${randomUUID()}`, description: "A synthetic catalog item.",
    imageUrl: "/demo/image-unavailable.webp", currency, priceInCents, inventoryCount: 10, isActive } });
}

function couponForm(code: string, currency: string, discountType = "FIXED", minimum = "0", id = "", revision = "", expected = "") {
  return form({ code, currency, discountType, minimum, id, revision, expected, discountValue: "5", isActive: "on" });
}

const cutover = (products: unknown[] = [], disableCouponCodes: string[] = []) =>
  saveIndianCommerce(settings(), actor, async () => true, { confirm: "REPRICE USD CATALOG IN INR", products, disableCouponCodes });

it("rejects a previously captured USD edit and incompatible archived reactivation after repricing", async () => {
  const existing = await product(2500);
  const archived = await product(2700, "usd", false);
  const capturedCsv = encodeCsv([catalogColumns, [existing.sku, existing.slug, existing.title, existing.description,
    2500, "", "", existing.imageUrl, true]]);
  const old = form({ id: existing.id, title: existing.title, description: existing.description, price: "25.00", imageUrl: existing.imageUrl,
    currency: "usd", expectedPrice: "2500", revision: existing.updatedAt.toISOString() });
  const repriced = { id: existing.id, price: 150_000_000, compareAt: 200_000_000 };
  expect(await cutover([{ ...repriced, price: catalogPriceLimit.inr + 1 }])).toBe(false);
  expect(await cutover([{ ...repriced, compareAt: catalogPriceLimit.inr + 1 }])).toBe(false);
  expect(await second.product.findUnique({ where: { id: existing.id } })).toMatchObject({ currency: "usd", priceInCents: 2500 });
  expect(await cutover([repriced])).toBe(true);
  expect(await updateProductDetails(null, old)).toMatchObject({ error: expect.stringContaining("Reload this product") });
  expect(await toggleProductActive(archived.id)).toMatchObject({ error: expect.stringContaining("cannot be activated") });
  expect(await second.product.findUnique({ where: { id: archived.id } })).toMatchObject({ currency: "usd", isActive: false });
  const candidate = await product(2700, "inr", false);
  const bulk = form({ status: "activate", confirm: "yes", productId: archived.id });
  bulk.append("productId", candidate.id);
  await expect(setBulkProductStatus(bulk)).rejects.toThrow("bulk=invalid");
  expect(await second.product.findUnique({ where: { id: candidate.id } })).toMatchObject({ isActive: false });
  expect(await importCatalog(capturedCsv, "update", actor, async () => true))
    .toMatchObject({ count: 0, errors: [expect.stringContaining("currency must match")] });
  expect(await createProduct(null, form({ title: "Stale USD product", description: "Fixture product description",
    price: "25.00", inventoryCount: "1", currency: "usd", imageUrl: existing.imageUrl,
  }))).toMatchObject({ error: expect.stringContaining("currency changed") });
  const current = await second.product.findUniqueOrThrow({ where: { id: existing.id } });
  expect(current).toMatchObject({ currency: "inr", priceInCents: 150_000_000 });
  old.set("currency", "inr");
  old.set("price", "1499999.99");
  old.set("expectedPrice", String(current.priceInCents));
  old.set("revision", current.updatedAt.toISOString());
  expect(await updateProductDetails(null, old)).toMatchObject({ success: true });
  expect(await updateProductDetails(null, old)).toMatchObject({ error: expect.stringContaining("Reload this product") });
  expect(await second.product.findUnique({ where: { id: existing.id } })).toMatchObject({ currency: "inr", priceInCents: 149_999_999 });
});

it("keeps stale fixed and threshold coupons in USD and preserves independent percentage discounts", async () => {
  const db = fixture.db;
  await db.indianCommerceSettings.deleteMany({ where: { id: "store" } });
  await expect(saveCoupon(couponForm("OLD-FIXED", "usd"))).rejects.toThrow("result=saved");
  const legacy = await second.coupon.findUniqueOrThrow({ where: { code: "OLD-FIXED" } });
  const expected = JSON.stringify({ discountType: legacy.discountType, discountValue: legacy.discountValue,
    minOrderInCents: legacy.minOrderInCents, isActive: legacy.isActive });
  await expect(saveCoupon(couponForm("AUTOPCT", "usd", "PERCENTAGE"))).rejects.toThrow("result=saved");
  expect(await cutover([], [legacy.code])).toBe(true);
  await expect(saveCoupon(couponForm("STALE-FIXED", "usd"))).rejects.toThrow("result=conflict");
  await expect(saveCoupon(couponForm("STALE-THRESHOLD", "usd", "PERCENTAGE", "1000"))).rejects.toThrow("result=conflict");
  await expect(saveCoupon(couponForm(legacy.code, "usd", "FIXED", "0", legacy.id, legacy.updatedAt.toISOString(), expected)))
    .rejects.toThrow("result=conflict");
  expect(await second.coupon.findUnique({ where: { id: legacy.id } })).toMatchObject({ currency: "usd", discountValue: 5,
    currentUses: 0, isActive: false });
  await expect(saveCoupon(couponForm("INR-FIXED", "inr"))).rejects.toThrow("result=saved");
  expect(await second.coupon.findUnique({ where: { code: "INR-FIXED" } })).toMatchObject({ currency: "inr", isActive: true, discountValue: 5 });
  await expect(saveCoupon(couponForm("PURE-PERCENT", "usd", "PERCENTAGE"))).rejects.toThrow("result=saved");
  const item = await product(1000, "inr");
  await addTax(item.id, 500);
  const quote = await priceCheckout(db, { items: [{ productId: item.id, quantity: 1 }], couponCode: "AUTOPCT", destination: address });
  expect(quote.snapshot.discount).toBe(50);
});

it("serializes a cutover racing with a USD monetary coupon submission", async () => {
  const db = fixture.db;
  await db.indianCommerceSettings.deleteMany({ where: { id: "store" } });
  await Promise.allSettled([cutover(), saveCoupon(couponForm("RACE-USD", "usd", "PERCENTAGE", "500"))]);
  const [config, coupon] = await Promise.all([
    second.indianCommerceSettings.findUnique({ where: { id: "store" } }),
    second.coupon.findUnique({ where: { code: "RACE-USD" } }),
  ]);
  expect(Boolean(config) !== Boolean(coupon)).toBe(true);
  if (coupon) {
    expect(coupon).toMatchObject({ currency: "usd", minOrderInCents: 500 });
    await db.coupon.update({ where: { id: coupon.id }, data: { isActive: false } });
    expect(await cutover()).toBe(true);
  }
});

async function addTax(productId: string, rateBps: number) {
  const effectiveFrom = "2025-01-01";
  await fixture.db.productTaxClassification.create({ data: { productId, effectiveFrom,
    classification: JSON.stringify({ hsn: "0000", rateBps, treatment: rateBps ? "TAXABLE" : "NIL_RATED",
      authority: "Synthetic service", effectiveFrom }) } });
}

it("applies independent USD provider and INR storage limits at exact boundaries", async () => {
  const db = fixture.db;
  await db.indianCommerceSettings.deleteMany({ where: { id: "store" } });
  const usd = await product(catalogPriceLimit.usd);
  const usdQuote = (quantity: number) => priceCheckout(db, { items: [{ productId: usd.id, quantity }] });
  expect((await usdQuote(1)).snapshot.total).toBe(catalogPriceLimit.usd);
  const penny = await product(1);
  await expect(priceCheckout(db, { items: [{ productId: usd.id, quantity: 1 }, { productId: penny.id, quantity: 1 }] }))
    .rejects.toThrow("online provider limit");
  await db.product.update({ where: { id: penny.id }, data: { isActive: false } });
  await db.product.update({ where: { id: usd.id }, data: { priceInCents: catalogPriceLimit.usd + 1 } });
  await expect(usdQuote(1)).rejects.toThrow("product price");
  await db.product.update({ where: { id: usd.id }, data: { isActive: false } });
  expect(await cutover()).toBe(true);
  const large = await product(catalogPriceLimit.inr, "inr");
  const remainder = await product(maxMinor - 2 * catalogPriceLimit.inr, "inr");
  await addTax(large.id, 0);
  await addTax(remainder.id, 0);
  const basket = { destination: address, items: [{ productId: large.id, quantity: 2 }, { productId: remainder.id, quantity: 1 }] };
  expect((await priceCheckout(db, basket)).snapshot.total).toBe(maxMinor);
  await db.product.update({ where: { id: remainder.id }, data: { priceInCents: maxMinor - 2 * catalogPriceLimit.inr + 1 } });
  await expect(priceCheckout(db, basket)).rejects.toThrow("subtotal exceeds");
  await db.product.update({ where: { id: large.id }, data: { priceInCents: catalogPriceLimit.inr + 1 } });
  await expect(priceCheckout(db, basket)).rejects.toThrow("product price");
  const taxed = await product(catalogPriceLimit.inr, "inr");
  await addTax(taxed.id, 500);
  const config = settings();
  config.shipping.zones[0].price = 50_000_000;
  await db.indianCommerceSettings.update({ where: { id: "store" }, data: { configuration: JSON.stringify(config) } });
  await expect(priceCheckout(db, { destination: address, items: [{ productId: taxed.id, quantity: 2 }] }))
    .rejects.toThrow("Amount exceeds the supported range");
});

it("quarantines incomplete and mismatched financial evidence and reports verified captures and refunds by currency", async () => {
  const db = fixture.db;
  const buyer = await db.user.create({ data: { email: "finance-buyer@example.test", passwordHash: "unusable-fixture" } });
  const date = new Date();
  const paid = async (currency: string | null, totalAmount: number, reference: string | null, demo = false) => db.order.create({
    data: { userId: buyer.id, customerEmail: buyer.email, currency, totalAmount, paymentIntentId: reference,
      paymentStatus: "PAID", ...(demo ? { orderNumber: `DEMO-${randomUUID()}` } : {}) },
  });
  const usd = await paid("usd", 5000, "pi_finance_fixture");
  const ambiguous = await paid(null, 90000, null);
  const missing = await paid("usd", 12000, "pi_missing_fixture");
  await db.checkoutAttempt.create({ data: { id: "finance-capture", quoteHash: "fixture", snapshot: "{}",
    currency: "usd", status: "PAID", totalAmount: 5000, paymentIntentId: usd.paymentIntentId } });
  const record = (order: typeof usd, currency: string, amount: number, status = "SUCCEEDED", demo = false) => db.refund.create({
    data: { orderId: order.id, paymentIntentId: order.paymentIntentId, currency, amount, status, source: demo ? "DEMO" : "SHOP",
      reason: "RETURN", requestKey: randomUUID(), ...(status === "SUCCEEDED" ? {
        confirmedAt: date, ...(demo ? {} : { chargeId: `ch_${randomUUID()}`, providerRefundId: `re_${randomUUID()}` }),
      } : {}) },
  });
  const settled = await record(usd, "usd", 500);
  const open = await record(usd, "usd", 700, "PENDING");
  const mismatch = await record(usd, "inr", 800);
  const unknown = await record(ambiguous, "usd", 600);
  const unmatched = await record(missing, "usd", 300);
  expect(await requestRefund({ orderId: usd.id, actor, amount: 100, reason: "RETURN", key: randomUUID() },
    async () => true)).toBeNull();
  const report = await financialSummary();
  expect(report.totals).toEqual([{ currency: "usd", gross: 5000n, successful: 500n, outstanding: 700n, net: 4500n }]);
  expect(report.unmatched).toEqual({ orders: 2, refunds: 3 });
  const evidence = await refundLedgerEvidence(second, false, [settled.id, open.id, mismatch.id, unknown.id, unmatched.id]);
  expect([settled.id, open.id, mismatch.id, unknown.id, unmatched.id].map(id => evidence.get(id))).toEqual([
    "VERIFIED_SETTLED", "VERIFIED_COMMITMENT", "NEEDS_RECONCILIATION", "NEEDS_RECONCILIATION", "NEEDS_RECONCILIATION",
  ]);
  expect((await merchantCustomer(buyer.id))?.totals).toMatchObject([{ currency: "usd", gross: 5000n, refunded: 500n }]);

  const demoINR = await paid("inr", 8900, null, true);
  const demoUSD = await paid("usd", 2200, null, true);
  await record(demoINR, "inr", 900, "SUCCEEDED", true);
  await record(demoUSD, "usd", 200, "SUCCEEDED", true);
  await record(demoUSD, "inr", 100, "SUCCEEDED", true);
  vi.stubEnv("SHOP_ENV", "india-demo");
  vi.stubEnv("SHOP_DISABLE_PAYMENTS", "1");
  vi.stubEnv("VERCEL_ENV", "");
  vi.stubEnv("DATABASE_URL", "file:./india-demo.db");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://127.0.0.1:3101");
  const sample = await financialSummary();
  expect(sample.totals).toMatchObject([
    { currency: "inr", gross: 8900n, successful: 900n, net: 8000n },
    { currency: "usd", gross: 2200n, successful: 200n, net: 2000n },
  ]);
  expect(sample.unmatched).toEqual({ orders: 0, refunds: 1 });
  expect((await merchantCustomer(buyer.id))?.totals).toMatchObject([
    { currency: "inr", gross: 8900n, refunded: 900n }, { currency: "usd", gross: 2200n, refunded: 200n },
  ]);
});
