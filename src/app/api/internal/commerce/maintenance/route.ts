import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { inspectCommerceHealth, runCommerceMaintenance } from "@/lib/commerce-maintenance";

const headers = { "Cache-Control": "private, no-store" };
const digest = (value: string) => createHash("sha256").update(value).digest();
function authorized(request: Request) {
  const secret = process.env.SHOP_OPERATIONS_TOKEN;
  return !!secret && secret.length >= 32 &&
    timingSafeEqual(digest(request.headers.get("authorization") ?? ""), digest(`Bearer ${secret}`));
}

export async function GET(request: Request) {
  if (!authorized(request)) return NextResponse.json({}, { status: 404, headers });
  try {
    const health = await inspectCommerceHealth();
    return NextResponse.json(health, { status: health.staleHeartbeat ? 503 : 200, headers });
  } catch {
    return NextResponse.json({}, { status: 503, headers });
  }
}

export async function POST(request: Request) {
  if (!authorized(request)) return NextResponse.json({}, { status: 404, headers });
  try {
    const result = await runCommerceMaintenance();
    return NextResponse.json(result, { status: result.status === "FAILED" ? 503 : 200, headers });
  } catch {
    return NextResponse.json({}, { status: 503, headers });
  }
}
