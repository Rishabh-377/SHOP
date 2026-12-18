import { bundledPublicDemo } from "../../../../../scripts/public-demo-config.cjs";
import { demoProduct } from "@/lib/public-demo/catalog";
import { getCatalogCurrency } from "@/lib/merchant-settings";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;

    if (!id || typeof id !== "string") {
      return NextResponse.json(
        { error: "A valid Product ID or slug is required" },
        { status: 400 }
      );
    }

    // Support lookup by either ID or Slug
    const product = bundledPublicDemo() ? demoProduct(id) : await prisma.product.findFirst({
      omit: { reservedCount: true },
      where: {
        OR: [{ id }, { slug: id }],
        isActive: true, currency: await getCatalogCurrency(),
      },
    });

    if (!product) {
      return NextResponse.json(
        { error: `Product '${id}' was not found or is no longer available` },
        { status: 404 }
      );
    }

    return NextResponse.json(product, {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error: any) {
    logger.error("Error fetching product by ID/slug", {}, error);
    return NextResponse.json(
      { error: "Failed to fetch product details" },
      { status: 500 }
    );
  }
}
