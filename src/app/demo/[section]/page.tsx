import { notFound } from "next/navigation";
import { demoExamples, demoMetrics } from "@/lib/public-demo/catalog";
import { bundledPublicDemo, publicDemoRequested } from "../../../../scripts/public-demo-config.cjs";
import { DemoShowcase } from "@/components/public-demo/DemoShowcase";
import { prisma } from "@/lib/prisma";
import { demoExamplesSchema } from "@/lib/public-demo/examples";
export const dynamic = "force-dynamic";
export default async function DemoPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  if (!publicDemoRequested() || !["orders", "merchant", "brand"].includes(section)) notFound();
  const examples = section === "merchant" ? (bundledPublicDemo() ? demoExamples : demoExamplesSchema.parse(
    (await prisma.$queryRaw<{ examples: unknown }[]>`SELECT examples FROM shop_demo_control.control WHERE id = 1`)[0]?.examples
  )) : undefined;
  const metrics = section === "merchant" ? (bundledPublicDemo() ? demoMetrics : {
    products: await prisma.product.count({ where: { isActive: true, currency: "inr" } }),
    categories: await prisma.category.count(),
  }) : undefined;
  return <DemoShowcase section={section} metrics={metrics} examples={examples} />;
}
