import { bundledPublicDemo } from "../../../../scripts/public-demo-config.cjs";
import { demoProducts } from "@/lib/public-demo/catalog";
import { getCatalogCurrency } from "@/lib/merchant-settings";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { catalogImage } from "@/lib/catalog-images";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get("search")?.trim().slice(0, 80);
  try {
    const products = bundledPublicDemo() ? demoProducts({ query, sort: "newest" }).slice(0, query ? 8 : undefined) : await prisma.product.findMany({
      omit: { reservedCount: true },
      where: {
        isActive: true, currency: await getCatalogCurrency(),
        ...(query ? { OR: [{ title: { contains: query } }, { description: { contains: query } }] } : {}),
      },
      ...(query ? { take: 8 } : {}),
      orderBy: {
        createdAt: "desc",
      },
    });

    return NextResponse.json(products.map((product) => ({ ...product, imageUrl: catalogImage(product.slug, product.imageUrl) })), {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error: any) {
    logger.error("Error fetching products from catalog", {}, error);
    return NextResponse.json(
      { error: "Failed to fetch catalog products" },
      { status: 500 }
    );
  }
}
