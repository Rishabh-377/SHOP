import { z } from "zod";
import { indianState } from "./indian-address";
import { isIndianState, utgstStates, type IndianState } from "./indian-jurisdictions";
import { allocateMinor, checkedMinor, maxMinor, roundedRatio } from "./money";

const gstinCharacters = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export function gstinChecksum(body: string) {
  let sum = 0;
  for (let index = body.length - 1; index >= 0; index--) {
    const value = gstinCharacters.indexOf(body[index]);
    if (value < 0) throw new Error("Invalid GSTIN character.");
    const product = value * ((body.length - index) % 2 === 1 ? 2 : 1);
    sum += Math.floor(product / 36) + product % 36;
  }
  return gstinCharacters[(36 - sum % 36) % 36];
}
export function validGstin(value: string) {
  return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(value) &&
    isIndianState(value.slice(0, 2)) && value[14] === gstinChecksum(value.slice(0, 14));
}

export const taxClassification = z.object({
  hsn: z.string().regex(/^(?:[0-9]{4}|[0-9]{6}|[0-9]{8})$/),
  treatment: z.enum(["TAXABLE", "EXEMPT", "NIL_RATED", "NON_GST"]),
  rateBps: z.number().int().min(0).max(10_000),
  effectiveFrom: z.iso.date(),
  authority: z.string().trim().min(4).max(300),
}).refine(tax => (tax.treatment === "TAXABLE") === (tax.rateBps > 0), "Only taxable classifications may have a positive GST rate.");

export const indianTaxSettings = z.object({
  legalName: z.string().trim().min(2).max(180),
  tradeName: z.string().trim().max(180),
  registration: z.enum(["REGULAR", "UNREGISTERED", "COMPOSITION", "UNSUPPORTED"]),
  gstin: z.string().trim().toUpperCase().max(15),
  supplierState: indianState,
  registeredAddress: z.string().trim().min(5).max(500),
  dispatchAddress: z.string().trim().min(5).max(500),
  dispatchState: indianState,
  priceMode: z.enum(["INCLUSIVE", "EXCLUSIVE"]),
  invoicePrefix: z.string().trim().toUpperCase().regex(/^[A-Z]{1,4}$/),
  eInvoice: z.enum(["REQUIRES_REVIEW", "B2C_OUTSIDE_MANDATE", "REQUIRED"]),
}).superRefine((settings, context) => {
  if (settings.registration === "REGULAR" && (!validGstin(settings.gstin) || !settings.gstin.startsWith(settings.supplierState))) {
    context.addIssue({ code: "custom", message: "Enter a structurally valid GSTIN for the supplier state.", path: ["gstin"] });
  }
  if (settings.registration === "UNREGISTERED" && settings.gstin) {
    context.addIssue({ code: "custom", message: "Unregistered merchants cannot supply a GSTIN.", path: ["gstin"] });
  }
});

export function indiaDate(date: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function indiaFinancialYear(date: Date) {
  const local = indiaDate(date);
  const year = Number(local.slice(0, 4)) - (local.slice(5, 7) < "04" ? 1 : 0);
  return year;
}

export function taxBreakdown(base: number, rateBps: number, inclusive: boolean, supplier: IndianState, destination: IndianState) {
  const amount = BigInt(checkedMinor(base));
  if (!Number.isInteger(rateBps) || rateBps < 0 || rateBps > 10_000) throw new RangeError("Invalid GST rate.");
  const rate = BigInt(rateBps);
  const tax = checkedMinor(roundedRatio(amount * rate, 10_000n + (inclusive ? rate : 0n)));
  const intra = supplier === destination;
  const cgst = intra ? Math.floor(tax / 2) : 0;
  const localTax = intra ? tax - cgst : 0;
  const ut = utgstStates.has(supplier);
  return {
    taxable: inclusive ? base - tax : base, tax, cgst, sgst: ut ? 0 : localTax,
    utgst: ut ? localTax : 0, igst: intra ? 0 : tax,
    gross: checkedMinor(inclusive ? amount : amount + BigInt(tax)),
  };
}

type TaxSettings = z.output<typeof indianTaxSettings>;
export type TaxClassification = z.output<typeof taxClassification>;
export function priceIndianSale(input: {
  merchant: TaxSettings;
  destination: IndianState;
  lines: readonly { amount: number; classification: TaxClassification }[];
  discount: number;
  shipping: number;
}) {
  const { merchant, lines, destination, discount, shipping } = input;
  if (!lines.length || merchant.dispatchState !== merchant.supplierState ||
      !["REGULAR", "UNREGISTERED"].includes(merchant.registration) || merchant.eInvoice !== "B2C_OUTSIDE_MANDATE") {
    throw new Error("This domestic tax scenario requires merchant review.");
  }
  const regular = merchant.registration === "REGULAR";
  if (regular && (lines.some(line => line.classification.treatment === "NON_GST") ||
      (lines.some(line => line.classification.treatment === "TAXABLE") &&
        lines.some(line => line.classification.treatment !== "TAXABLE")))) {
    throw new Error("This basket needs review for separate supply documents.");
  }
  const inclusive = merchant.priceMode === "INCLUSIVE";
  const discounts = allocateMinor(discount, lines.map(line => line.amount));
  const split = (amount: number, rate: number) => taxBreakdown(amount, regular ? rate : 0, inclusive, merchant.supplierState, destination);
  const rated = lines.map(({ classification, amount }, index) => ({
    classification, discount: discounts[index], ...split(amount - discounts[index], classification.rateBps),
  }));
  const first = lines[0].classification;
  if (regular && shipping && lines.some(({ classification }) =>
    classification.rateBps !== first.rateBps || classification.treatment !== first.treatment)) {
    throw new Error("This basket needs shipping tax review. Choose free shipping or order these items separately.");
  }
  const delivery = split(shipping, first.rateBps);
  const sum = (key: keyof ReturnType<typeof taxBreakdown>) =>
    checkedMinor(rated.reduce((sum, row) => sum + BigInt(row[key]), BigInt(delivery[key])));
  return { lines: rated, shipping: delivery, taxable: sum("taxable"), tax: sum("tax"),
    cgst: sum("cgst"), sgst: sum("sgst"), utgst: sum("utgst"), igst: sum("igst"), total: sum("gross") };
}

export const moneyField = z.number().int().min(0).max(maxMinor);
