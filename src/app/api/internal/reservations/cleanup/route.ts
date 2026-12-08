import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { logAuditEvent } from "@/lib/audit";
import { logger } from "@/lib/logger";
import { cleanExpiredReservations } from "@/lib/reservation-cleanup";

const headers = { "Cache-Control": "private, no-store" };
const digest = (value: string) => createHash("sha256").update(value).digest();

export async function POST(request: Request) {
  const secret = process.env.STOCK_CLEANUP_TOKEN;
  const auth = request.headers.get("authorization") ?? "";
  if (!secret || secret.length < 32 || !timingSafeEqual(digest(auth), digest(`Bearer ${secret}`))) {
    return NextResponse.json({}, { status: 404, headers });
  }
  const runId = randomUUID();
  try {
    const results = await cleanExpiredReservations();
    await logAuditEvent({ action: "STOCK_RESERVATION_CLEANUP", details: { runId, results } });
    const context = { runId, processed: results.length, outcomes: results.map(({ outcome }) => outcome) };
    const needsAttention = results.some(({ outcome }) => outcome !== "TERMINAL" && outcome !== "PAYMENT_PROCESSING");
    if (needsAttention) logger.warn("stock_cleanup_needs_attention", context);
    else logger.info("stock_cleanup_completed", context);
    return NextResponse.json({ results }, { headers });
  } catch {
    logger.error("stock_cleanup_failed", { runId });
    return NextResponse.json({ error: "Cleanup will need retry" }, { status: 503, headers });
  }
}
