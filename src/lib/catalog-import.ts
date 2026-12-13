import type { StaffGuard } from "./staff-security";
import { catalogCurrency } from "./indian-commerce";
import { catalogPriceLimit, supportedCatalogPrice } from "./money";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "./prisma";
import { recordInventory } from "./inventory-movements";
import { staffAllowed } from "./staff-permissions";
import { stockTransaction } from "./stock-transaction";

export const catalogColumns = ["sku", "slug", "title", "description", "price_minor", "available_stock", "category_slug", "image_path", "active"] as const;
export const currencyCatalogColumns = [...catalogColumns, "currency"] as const;
export const maxCatalogBytes = 128 * 1024;

function csvRecords(input: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let state: "ready" | "plain" | "quoted" | "closed" = "ready";
  const cell = () => { row.push(value); value = ""; state = "ready"; };
  const line = () => { cell(); if (row.some(entry => entry !== "")) rows.push(row); row = []; };
  for (let i = 0; i < input.length; i++) {
    const character = input[i];
    if (state === "quoted") {
      if (character === '"' && input[i + 1] === '"') { value += '"'; i++; }
      else if (character === '"') state = "closed";
      else value += character;
      continue;
    }
    if (character === ",") cell();
    else if (character === "\n" || character === "\r") {
      if (character === "\r" && input[i + 1] === "\n") i++;
      line();
      if (rows.length > 101) throw new Error("Limit imports to 100 data rows.");
    } else if (character === '"' && state === "ready") state = "quoted";
    else if (character === '"' || state === "closed") throw new Error("Invalid CSV quoting.");
    else { value += character; state = "plain"; }
  }
  if (state === "quoted") throw new Error("Invalid CSV quoting.");
  line();
  return rows;
}

const slug = z.string().max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const price = z.string().regex(/^\d{1,9}$/).transform(Number).pipe(z.number().int().min(1).max(catalogPriceLimit.inr));
const stock = z.string().regex(/^\d{1,10}$/).transform(Number).pipe(z.number().int().min(0).max(2147483647));
const rowSchema = z.object({
  sku: z.string().min(1).max(64).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/),
  slug,
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().min(3).max(4000),
  price_minor: price,
  currency: z.enum(["usd", "inr"]).default("usd"),
  available_stock: z.union([z.literal(""), stock]),
  category_slug: z.union([z.literal(""), slug]),
  image_path: z.string().max(180).regex(/^(?:\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:png|jpe?g|webp|avif))?$/),
  active: z.enum(["true", "false"]),
}).refine(row => supportedCatalogPrice(row.price_minor, row.currency), { path: ["price_minor"] });
export type CatalogRow = z.output<typeof rowSchema>;
export type ImportMode = "create" | "update";

export function parseCatalog(raw: string) {
  if (Buffer.byteLength(raw) > maxCatalogBytes || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(raw)) {
    return { rows: [], errors: ["Upload a UTF-8 CSV no larger than 128 KiB."] };
  }
  let records: string[][];
  try { records = csvRecords(raw.replace(/^\ufeff/, "")); } catch (error) {
    return { rows: [], errors: [(error as Error).message] };
  }
  const headers = records.shift();
  const columns = headers?.length === catalogColumns.length ? catalogColumns : currencyCatalogColumns;
  if (!headers || headers.length !== columns.length || headers.some((header, i) => header !== columns[i]) || !records.length || records.length > 100) {
    return { rows: [], errors: ["Use the supplied CSV headers with 1–100 data rows."] };
  }
  const rows: CatalogRow[] = [];
  const errors: string[] = [];
  const skus = new Set<string>();
  const slugs = new Set<string>();
  records.forEach((record, i) => {
    const label = `Record ${i + 1}`;
    if (record.length !== columns.length) { errors.push(`${label}: wrong number of columns.`); return; }
    const parsed = rowSchema.safeParse(Object.fromEntries(columns.map((name, j) => [name, record[j].trim()])));
    if (!parsed.success) { errors.push(`${label}: invalid ${parsed.error.issues.map(issue => issue.path.join(".")).join(", ")}.`); return; }
    const entry = parsed.data;
    const sku = entry.sku.toLowerCase();
    if (skus.has(sku) || slugs.has(entry.slug)) errors.push(`${label}: duplicate SKU or slug.`);
    skus.add(sku);
    slugs.add(entry.slug);
    rows.push(entry);
  });
  return { rows, errors };
}

async function planCatalog(tx: Prisma.TransactionClient, rows: CatalogRow[], mode: ImportMode) {
  const errors: string[] = [];
  const storeCurrency = await catalogCurrency(tx);
  const categories = new Map((await tx.category.findMany({ where: { slug: { in: rows.map(row => row.category_slug) } },
    select: { slug: true, id: true } })).map(category => [category.slug, category.id]));
  const skus = Prisma.join(rows.map(row => row.sku.toLowerCase()));
  const slugs = Prisma.join(rows.map(row => row.slug));
  const listings = await tx.$queryRaw<Array<{ id: string; sku: string | null; slug: string; available: number; currency: string }>>(Prisma.sql`
    SELECT id, sku, slug, currency, inventory_count AS available FROM products WHERE lower(sku) IN (${skus}) OR slug IN (${slugs})`);
  const plan = rows.map((row, i) => {
    const sameSku = listings.filter(item => item.sku?.toLowerCase() === row.sku.toLowerCase());
    const sameSlug = listings.find(item => item.slug === row.slug);
    const existing = sameSku.length === 1 && sameSku[0].id === sameSlug?.id ? sameSlug : null;
    const categoryId = row.category_slug ? categories.get(row.category_slug) : null;
    const label = `Record ${i + 1}`;
    if (row.currency !== storeCurrency || (existing && existing.currency !== row.currency)) {
      errors.push(`${label}: currency must match the store and any existing product pricing.`);
    }
    if (categoryId === undefined) errors.push(`${label}: unknown category slug.`);
    if (mode === "create" && (sameSku.length || sameSlug)) errors.push(`${label}: SKU or slug already exists.`);
    if (mode === "update" && !existing) errors.push(`${label}: SKU and slug must identify the same existing product.`);
    if (mode === "update" && row.available_stock !== "" && existing?.available !== row.available_stock) {
      errors.push(`${label}: stock differs from the current available balance. Use an inventory adjustment.`);
    }
    return { row, existing, categoryId };
  });
  return { plan, errors };
}

export async function previewCatalog(raw: string, mode: ImportMode) {
  const { rows, errors } = parseCatalog(raw);
  if (errors.length) return { rows: [], errors };
  const planned = await prisma.$transaction(tx => planCatalog(tx, rows, mode), { isolationLevel: "Serializable" });
  return { rows, errors: planned.errors };
}

export async function importCatalog(raw: string, mode: ImportMode, actorId: string, guard: StaffGuard) {
  const { rows, errors } = parseCatalog(raw);
  if (errors.length) return { count: 0, errors };
  return stockTransaction(async tx => {
    if (!await guard(tx) || !await staffAllowed(tx, actorId, "products.write") ||
        (mode === "create" && !await staffAllowed(tx, actorId, "inventory.write"))) {
      return { count: 0, errors: ["Import access is unavailable."] };
    }
    const next = await planCatalog(tx, rows, mode);
    if (next.errors.length) return { count: 0, errors: next.errors };
    for (const { row, existing, categoryId } of next.plan) {
      const data = { title: row.title, description: row.description, priceInCents: row.price_minor,
        categoryId, imageUrl: row.image_path || "/demo/image-unavailable.webp", isActive: row.active === "true" };
      if (existing) await tx.product.update({ where: { id: existing.id }, data });
      else {
        const count = row.available_stock === "" ? 0 : row.available_stock;
        const listing = await tx.product.create({ data: { ...data, sku: row.sku, slug: row.slug, currency: row.currency, inventoryCount: count } });
        await recordInventory(tx, { productId: listing.id, type: "INITIAL", availableDelta: count, reservedDelta: 0,
          actorId, reason: "CSV product creation" });
      }
    }
    await tx.auditLog.create({ data: { userId: actorId, action: "CATALOG_CSV_IMPORTED", details: JSON.stringify({ mode, count: rows.length }) } });
    return { count: rows.length, errors: [] };
  }, true);
}
