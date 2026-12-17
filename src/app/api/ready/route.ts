import { publicDemoRequested } from "../../../../scripts/public-demo-config.cjs";
import { verifyPublicDemoDatabase } from "../../../../scripts/public-demo-database.cjs";
export const dynamic = "force-dynamic";
export async function GET() {
  if (!publicDemoRequested()) return Response.json({ status: "unavailable" }, { status: 503 });
  try {
    await verifyPublicDemoDatabase();
    return Response.json({ status: "ready" }, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ status: "unavailable" }, { status: 503 }); }
}
