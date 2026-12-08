import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { logAuditEvent } from "@/lib/audit";
import { cleanExpiredReservations } from "@/lib/reservation-cleanup";

const headers = { "Cache-Control": "private, no-store" };
const digest = (value: string) => createHash("sha256").update(value).digest();

export async function POST(request: Request) {
  const secret = process.env.STOCK_CLEANUP_TOKEN;
  const auth = request.headers.get("authorization") ?? "";
  if (!secret || secret.length < 32 || !timingSafeEqual(digest(auth), digest(`Bearer ${secret}`))) {
    return NextResponse.json({}, { status: 404, headers });
  }
  try {
    const results = await cleanExpiredReservations();
    await logAuditEvent({ action: "STOCK_RESERVATION_CLEANUP", details: { results } });
    return NextResponse.json({ results }, { headers });
  } catch {
    return NextResponse.json({ error: "Cleanup will need retry" }, { status: 503, headers });
  }
}
