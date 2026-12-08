import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { VerifyCartRequestSchema } from "@/lib/validation";
import { logger } from "@/lib/logger";
import type { ValidatedCartItem, VerifyCartResponse } from "@/types/api";

export async function POST(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON in request body" },
        { status: 400 }
      );
    }

    const payload = Array.isArray(body) ? { items: body } : body;
    const parseResult = VerifyCartRequestSchema.safeParse(payload);

    if (!parseResult.success) {
      return NextResponse.json(
        { error: parseResult.error.issues[0].message },
        { status: 400 }
      );
    }

    const { items } = parseResult.data;

    // Aggregate quantities for duplicate product entries
    const requestedItemsMap = new Map<string, number>();
    for (const item of items) {
      const currentQty = requestedItemsMap.get(item.productId) ?? 0;
      requestedItemsMap.set(item.productId, currentQty + item.quantity);
    }

    const productIds = Array.from(requestedItemsMap.keys());

    // Fetch live catalog data directly from database
    const dbProducts = await prisma.product.findMany({
      where: {
        id: { in: productIds },
        isActive: true,
      },
    });

    const dbProductsMap = new Map(dbProducts.map((p) => [p.id, p]));

    // Check for missing/archived products
    const missingProductIds = productIds.filter((id) => !dbProductsMap.has(id));
    if (missingProductIds.length > 0) {
      return NextResponse.json(
        {
          error: `One or more products in your cart are no longer available.`,
        },
        { status: 404 }
      );
    }

    // Calculate server-authoritative totals and detect stock limits
    let calculatedTotal = 0;
    let itemCount = 0;
    const validatedItems: ValidatedCartItem[] = [];

    for (const [productId, quantity] of requestedItemsMap.entries()) {
      const product = dbProductsMap.get(productId)!;
      const lineTotalInCents = product.priceInCents * quantity;

      calculatedTotal += lineTotalInCents;
      itemCount += quantity;

      validatedItems.push({
        productId: product.id,
        title: product.title,
        priceInCents: product.priceInCents,
        imageUrl: product.imageUrl,
        quantity,
        lineTotalInCents,
        inventoryCount: product.inventoryCount,
      });
    }

    const response: VerifyCartResponse = {
      items: validatedItems,
      calculatedTotal,
      itemCount,
    };

    return NextResponse.json(response, { status: 200 });
  } catch (error: any) {
    logger.error("Error verifying cart totals", {}, error);
    return NextResponse.json(
      { error: "Failed to verify cart totals" },
      { status: 500 }
    );
  }
}
