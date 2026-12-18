import { demoMetrics } from "@/lib/public-demo/catalog";
import { publicDemoRequested, validatePublicDemo } from "../../../../scripts/public-demo-config.cjs";
import { verifyPublicDemoDatabase } from "../../../../scripts/public-demo-database.cjs";
export const dynamic = "force-dynamic";
export async function GET() {
  if (!publicDemoRequested()) return Response.json({ status: "unavailable" }, { status: 503 });
  try {
    if (validatePublicDemo().postgres) await verifyPublicDemoDatabase();
    else if (!demoMetrics.products || !demoMetrics.categories) throw new Error("Bundled catalog unavailable.");
    return Response.json({ status: "ready" }, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ status: "unavailable" }, { status: 503 }); }
}
