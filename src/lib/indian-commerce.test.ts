import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { indianAddress } from "./indian-address";
import { indianCommerceSettings } from "./indian-commerce";
import { allocateReturnUnits } from "./indian-documents";
import { merchantPinCoverage } from "./indian-shipping";
import { gstinChecksum, indiaFinancialYear, priceIndianSale, validGstin } from "./indian-tax";
import { allocateMinor, checkedMinor, formatMoney, maxMinor } from "./money";
import { reportingPeriod } from "./reporting-period";

export const sample = indianCommerceSettings.parse({
  merchant: { legalName: "Synthetic India", tradeName: "", registration: "REGULAR", gstin: "27AAAAA0000A1Z2",
    supplierState: "27", dispatchState: "27", registeredAddress: "Synthetic locality, Mumbai",
    dispatchAddress: "Synthetic dispatch location", priceMode: "EXCLUSIVE", invoicePrefix: "SIM", eInvoice: "B2C_OUTSIDE_MANDATE" },
  shipping: { coverageReference: "India Post demo lookup", excludedPins: ["400002"], zones: [
    { name: "Mumbai demo", state: "27", priority: 2, pins: ["400001"], ranges: [], price: 2000, freeAt: 170000, estimatedDays: [2, 4] },
    { name: "Mumbai priority demo", state: "27", priority: 1, pins: [], ranges: [["400001", "400002"]], price: 1000, freeAt: 160000, estimatedDays: [2, 3] },
    { name: "Bengaluru demo", state: "29", priority: 3, pins: ["560001"], ranges: [], price: 1000, freeAt: null, estimatedDays: [3, 5] },
  ] },
});
export const syntheticTax = { hsn: "0000", treatment: "TAXABLE" as const, rateBps: 500,
  effectiveFrom: "2025-01-01", authority: "Synthetic test classification" };

it("formats INR in lakh groupings and preserves USD and unverified amounts", () => {
  expect(formatMoney(123456789, "inr")).toBe("₹12,34,567.89");
  expect(formatMoney(123456789, "usd")).toBe("$1,234,567.89");
  expect(formatMoney(100, null)).toContain("currency unverified");
  expect(() => checkedMinor(1.5)).toThrow(RangeError);
  expect(() => checkedMinor(BigInt(maxMinor) + 1n)).toThrow(RangeError);
  expect(allocateMinor(2, [1, 1, 1])).toEqual([1, 1, 0]);
  expect(allocateMinor(maxMinor - 1, [maxMinor - 1, 1])).toEqual([maxMinor - 2, 1]);
});

it("normalizes an Indian mobile and rejects landlines, unknown jurisdictions and invalid PIN syntax", () => {
  const address = { name: "A", phone: "98765 43210", street: "1 Test lane", locality: "Fort",
    city: "Mumbai", state: "27", postalCode: "400001", country: "IN" };
  expect(indianAddress.parse(address).phone).toBe("+919876543210");
  for (const change of [{ phone: "02222620000" }, { state: "25" }, { postalCode: "000001" }, { country: "US" }]) {
    expect(indianAddress.safeParse({ ...address, ...change }).success).toBe(false);
  }
});

it("checks GSTIN checksum and supplier jurisdiction without verifying registration", () => {
  expect(gstinChecksum("27AAAAA0000A1Z")).toBe("2");
  expect(validGstin(sample.merchant.gstin)).toBe(true);
  expect(validGstin("27AAAAA0000A1Z1")).toBe(false);
  expect(indianCommerceSettings.safeParse({ ...sample, merchant: { ...sample.merchant, supplierState: "29" } }).success).toBe(false);
});

it("applies PIN exclusions before matching state coverage and unique zone priorities", () => {
  expect(merchantPinCoverage(sample.shipping, { country: "IN", state: "27", postalCode: "400001" }, 100)).toMatchObject({ price: 1000 });
  expect(merchantPinCoverage(sample.shipping, { country: "IN", state: "27", postalCode: "400001" }, 160000)).toMatchObject({ price: 0 });
  expect(merchantPinCoverage(sample.shipping, { country: "IN", state: "27", postalCode: "400002" }, 100)).toBeNull();
  expect(merchantPinCoverage(sample.shipping, { country: "IN", state: "29", postalCode: "400001" }, 100)).toBeNull();
});

it("applies intra-state, inter-state and UT GST with exact line, discount and freight reconciliation", () => {
  const input = { merchant: sample.merchant, destination: "27" as const, discount: 201, shipping: 1000,
    lines: [{ amount: 10000, classification: syntheticTax }, { amount: 20000, classification: syntheticTax }] };
  const intra = priceIndianSale(input);
  expect(intra.lines.map(line => line.discount)).toEqual([67, 134]);
  expect(intra).toMatchObject({ taxable: 30799, tax: 1540, total: 32339, igst: 0, utgst: 0 });
  expect(intra.shipping).toMatchObject({ taxable: 1000, tax: 50, gross: 1050 });
  expect(intra.cgst + intra.sgst).toBe(1540);
  expect(priceIndianSale({ ...input, destination: "29" })).toMatchObject({ igst: 1540, cgst: 0, sgst: 0 });
  expect(priceIndianSale({ ...input, destination: "04", merchant: { ...sample.merchant, supplierState: "04", dispatchState: "04" } }))
    .toMatchObject({ utgst: intra.sgst, sgst: 0, igst: 0 });
});

it("extracts inclusive GST, rounds paise deterministically and supports reviewed effective rates", () => {
  const input = { merchant: { ...sample.merchant, priceMode: "INCLUSIVE" as const },
    destination: "27" as const, discount: 0, shipping: 0,
    lines: [{ amount: 10500, classification: syntheticTax }, { amount: 11200, classification: { ...syntheticTax, rateBps: 1200 } }] };
  expect(priceIndianSale(input)).toMatchObject({ taxable: 20000, tax: 1700, total: 21700 });
  expect(priceIndianSale({ ...input, discount: 1 }).total).toBe(21699);
  expect(() => priceIndianSale({ ...input, shipping: 3 })).toThrow(/shipping tax review/);
  expect(() => priceIndianSale({ ...input, merchant: { ...input.merchant, eInvoice: "REQUIRED" } })).toThrow(/merchant review/);
  expect(() => priceIndianSale({ ...input, merchant: { ...input.merchant, registration: "COMPOSITION" } })).toThrow(/merchant review/);
  expect(priceIndianSale({ ...input, merchant: { ...input.merchant, registration: "UNREGISTERED", gstin: "" } }).tax).toBe(0);
});

it("starts the Indian financial year at midnight IST and allocates partial credit amounts without drift", () => {
  const before = new Date("2026-03-31T18:29:59Z");
  const after = new Date("2026-03-31T18:30:00Z");
  expect([indiaFinancialYear(before), indiaFinancialYear(after)]).toEqual([2025, 2026]);
  expect(reportingPeriod({ period: "fy" }, after, 330)?.from).toEqual(after);
  const original = { taxable: 101, cgst: 2, sgst: 3, utgst: 0, igst: 0 };
  const credits = [0, 1, 2].map(done => allocateReturnUnits(original, 3, done, 1));
  expect(credits.reduce((sum, credit) => sum + credit.gross, 0)).toBe(106);
  expect(credits.reduce((sum, credit) => sum + credit.tax, 0)).toBe(5);
  expect(() => allocateReturnUnits(original, 3, 2, 2)).toThrow(RangeError);
});

it("rehearses the additive currency migration with a historical order, reservation and conflicting refund", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`
      CREATE TABLE products (id TEXT PRIMARY KEY, price_in_cents INTEGER);
      CREATE TABLE coupons (id TEXT PRIMARY KEY, discount_value INTEGER);
      CREATE TABLE orders (id TEXT PRIMARY KEY, payment_intent_id TEXT, total_amount INTEGER, user_id TEXT);
      CREATE TABLE refunds (id TEXT PRIMARY KEY, order_id TEXT, amount INTEGER, currency TEXT);
      CREATE TABLE addresses (id TEXT PRIMARY KEY, postal_code TEXT);
      CREATE TABLE checkout_attempts (id TEXT PRIMARY KEY, payment_intent_id TEXT, currency TEXT, snapshot TEXT);
      INSERT INTO products VALUES ('usd-product', 1999);
      INSERT INTO coupons VALUES ('usd-coupon', 500);
      INSERT INTO orders VALUES ('legacy', 'pi_fixture', 1950, 'owner'), ('exception', NULL, 1000, 'owner');
      INSERT INTO checkout_attempts VALUES ('attempt', 'pi_fixture', 'usd', '{"amount":1950}'), ('open', NULL, 'usd', '{}');
      INSERT INTO refunds VALUES ('refund', 'exception', 100, 'eur');
      INSERT INTO addresses VALUES ('address', '01234');
    `);
    db.exec(readFileSync("prisma/indian_currency_sqlite.sql", "utf8"));
    expect(db.prepare("SELECT currency, total_amount, user_id, tax_amount, financial_snapshot FROM orders WHERE id='legacy'").get())
      .toEqual({ currency: "usd", total_amount: 1950, user_id: "owner", tax_amount: 0, financial_snapshot: null });
    expect(db.prepare("SELECT currency FROM orders WHERE id='exception'").get()).toEqual({ currency: null });
    expect(db.prepare("SELECT currency, snapshot FROM checkout_attempts WHERE id='open'").get()).toEqual({ currency: "usd", snapshot: "{}" });
    expect(db.prepare("SELECT currency, price_in_cents FROM products").get()).toEqual({ currency: "usd", price_in_cents: 1999 });
  } finally { db.close(); }
});
