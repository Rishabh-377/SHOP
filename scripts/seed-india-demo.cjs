module.exports = async function seedIndiaDemo(tx, legacy) {
  const configuration = {
    merchant: {
      legalName: "SHOP India Demonstration", tradeName: "SHOP India Demo",
      registration: "REGULAR", gstin: "27AAAAA0000A1Z2", supplierState: "27",
      registeredAddress: "Synthetic supplier premises, Mumbai, Maharashtra 400001",
      dispatchAddress: "Synthetic dispatch premises, Mumbai, Maharashtra 400001",
      dispatchState: "27", priceMode: "EXCLUSIVE", invoicePrefix: "SIM", eInvoice: "B2C_OUTSIDE_MANDATE",
    },
    shipping: {
      coverageReference: "India Post lookup for Mumbai GPO 400001 and Bengaluru GPO 560001. Synthetic local demo coverage.",
      excludedPins: [],
      zones: [
        { name: "Mumbai GPO demo", state: "27", priority: 10, pins: ["400001"], ranges: [], price: 7000, freeAt: 149900, estimatedDays: [2, 3] },
        { name: "Bengaluru GPO demo", state: "29", priority: 20, pins: ["560001"], ranges: [], price: 10000, freeAt: 149900, estimatedDays: [3, 6] },
      ],
    },
  };
  await tx.indianCommerceSettings.upsert({ where: { id: "store" }, update: {},
    create: { id: "store", configuration: JSON.stringify(configuration) } });
  for (const [index, price] of [69900, 109900, 169900, 199900, 219900, 79900, 94900, 149900].entries()) {
    const sample = legacy[index * 7];
    const slug = `india-${sample.slug}`;
    await tx.product.updateMany({ where: { slug, sku: `IN-DEMO-${index + 1}`, title: sample.title,
      imageUrl: "/demo/image-unavailable.webp" }, data: { imageUrl: sample.imageUrl } });
    const product = await tx.product.upsert({ where: { slug }, update: {}, create: {
      title: sample.title, slug, sku: `IN-DEMO-${index + 1}`, description: sample.description, currency: "inr",
      priceInCents: price, categoryId: sample.categoryId, imageUrl: sample.imageUrl, isFeatured: index < 4, inventoryCount: 20,
    } });
    await tx.inventoryMovement.upsert({ where: { id: `opening:${product.id}` }, update: {}, create: {
      id: `opening:${product.id}`, productId: product.id, type: "OPENING", availableDelta: 20, reservedDelta: 0,
      reason: "Synthetic INR catalog opening stock",
    } });
    const effectiveFrom = "2025-01-01";
    await tx.productTaxClassification.upsert({ where: { productId_effectiveFrom: { productId: product.id, effectiveFrom } },
      update: {}, create: { productId: product.id, effectiveFrom, classification: JSON.stringify({
        hsn: "0000", treatment: "TAXABLE", rateBps: index < 4 ? 500 : 1200, effectiveFrom,
        authority: "Synthetic classification for demonstration only",
      }) } });
  }
  await tx.coupon.upsert({ where: { code: "INDIADEMO" }, update: {}, create: {
    code: "INDIADEMO", discountType: "FIXED", discountValue: 5000, currency: "inr", maxUses: 20,
  } });
};
