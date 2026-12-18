import catalog from "../../../scripts/demo-catalog.cjs";
import commerce from "../../../scripts/public-demo-commerce.json";
import examples from "../../../scripts/public-demo-examples.json";
import { isPublicDemoAsset } from "../../../scripts/public-demo-config.cjs";
import { indianCommerceSettings } from "../indian-commerce";
import { demoExamplesSchema } from "./examples";
import type { CheckoutPricingSource } from "../checkout-pricing";

function immutable<T extends object>(value: T): T {
  for (const member of Object.values(value)) {
    if (member && typeof member === "object") immutable(member);
  }
  return Object.freeze(value);
}

const groups = immutable(catalog.map(([name, slug, description, entries]) => {
  const category = { id: "demo8d1-cat-" + slug, name, slug, description };
  const products = entries.map(([title, base, details, image], index) => {
    const slug = "demo-" + title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const id = "demo8d1-" + slug;
    const path = "/demo/" + image + ".webp";
    return {
      id, slug, title, category, categoryId: category.id, currency: "inr", sku: id,
      description: details + " " + description, priceInCents: base * 20, compareAtCents: null,
      isActive: true, isFeatured: index === 0, inventoryCount: [18, 32, 11, 24, 4, 8, 16][index % 7],
      imageUrl: isPublicDemoAsset(path) ? path : "/demo/image-unavailable.webp",
      galleryUrls: null, specifications: null, lowStockThreshold: null,
    };
  });
  return { category, products };
}));

const products = groups.flatMap(group => group.products);
const byId = new Map(products.map(product => [product.id, product]));
const taxes = new Map(groups.flatMap(group => group.products.map((product, index) => [
  product.id, JSON.stringify({ hsn: "0000", treatment: "TAXABLE", rateBps: index < 4 ? 500 : 1200,
    effectiveFrom: "2025-01-01", authority: "Synthetic demonstration only" }),
] as const)));

export const demoCommerce = immutable({ ...indianCommerceSettings.parse(commerce), revision: 1 });
export const demoExamples = immutable(demoExamplesSchema.parse(examples));
export const demoCategories = immutable(groups.map(group => group.category).sort((a, b) => a.name.localeCompare(b.name)));
export const demoMetrics = immutable({ products: products.length, categories: demoCategories.length });

export function demoProduct(id: string) {
  return byId.get(id) ?? products.find(product => product.slug === id) ?? null;
}

export function demoProducts({ category = "", sort = "", query = "", collection = "" } = {}) {
  const search = query.toLowerCase();
  return products.filter(product => (!category || product.category.slug === category) &&
    (!collection || product.isFeatured) &&
    (!search || product.title.toLowerCase().includes(search) || product.description.toLowerCase().includes(search)))
    .sort((a, b) => {
      const primary = sort === "price_asc" ? a.priceInCents - b.priceInCents :
        sort === "price_desc" ? b.priceInCents - a.priceInCents :
        sort === "newest" ? 0 : Number(b.isFeatured) - Number(a.isFeatured);
      return primary || a.id.localeCompare(b.id);
    });
}

export const demoPricingSource: CheckoutPricingSource = {
  async products(ids) { return ids.flatMap(id => byId.get(id) ?? []); },
  async coupon() { return null; },
  async commerce() { return demoCommerce; },
  async classifications(ids, date) {
    const effectiveFrom = "2025-01-01";
    if (date < effectiveFrom) return [];
    return ids.flatMap(productId => {
      const classification = taxes.get(productId);
      return classification ? [{ productId, effectiveFrom, classification }] : [];
    });
  },
  async indianCatalog() { return true; },
};
