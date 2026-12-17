import { randomUUID } from "node:crypto";
import { prisma } from "./prisma";
import { logger } from "./logger";
import { cleanExpiredReservations } from "./reservation-cleanup";
import { executeRefund, refundExecutionEnabled } from "./stripe-refunds";
import { razorpayClient, razorpayConfig } from "./razorpay";
import { runRazorpayMaintenance } from "./razorpay-maintenance";
import { executeRazorpayRefund, fetchRazorpayRefund } from "./razorpay-refunds";
import { stockTransaction } from "./stock-transaction";

const job = "commerce";
const expectedIntervalMs = 5 * 60 * 1000;

export async function inspectCommerceHealth(now = new Date()) {
  const staleBefore = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const [heartbeat, staleRefunds, reconciliation] = await Promise.all([
    prisma.operationalHeartbeat.findUnique({ where: { job } }),
    prisma.refund.count({ where: { status: "PENDING", source: { not: "DEMO" }, createdAt: { lte: staleBefore } } }),
    prisma.$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(*) AS count FROM (
        SELECT 'PAYMENT' AS kind, payment_intent_id AS evidence_id FROM payment_reconciliations WHERE created_at <= ${staleBefore}
        UNION ALL SELECT 'REFUND', key FROM refund_exceptions WHERE created_at <= ${staleBefore}
      ) evidence WHERE NOT EXISTS (
        SELECT 1 FROM reconciliation_reviews r WHERE r.kind = evidence.kind AND r.evidence_id = evidence.evidence_id AND r.status = 'RESOLVED'
      )`,
  ]);
  const config = razorpayConfig();
  const staleCases = config ? await prisma.providerPaymentIssue.count({ where: {
    account: config.account, environment: config.environment, resolvedAt: null, createdAt: { lte: staleBefore },
  } }) : Number(reconciliation[0]?.count ?? 0);
  const staleHeartbeat = !heartbeat?.succeededAt || now.getTime() - heartbeat.succeededAt.getTime() > expectedIntervalMs;
  if (staleHeartbeat) logger.warn("commerce_heartbeat_missing");
  if (staleRefunds) logger.warn("refund_pending_stale", { count: staleRefunds });
  if (staleCases) logger.warn("reconciliation_backlog", { count: staleCases });
  return { staleHeartbeat, staleRefunds, staleCases, status: heartbeat?.result ?? null, succeededAt: heartbeat?.succeededAt ?? null };
}

export async function runCommerceMaintenance(now = new Date()) {
  if (process.env.SHOP_ENV === "public-demo" || process.env.SHOP_PUBLIC_DEMO === "1")
    throw new Error("Commerce maintenance is disabled in the public demo.");
  const lease = randomUUID();
  const leaseUntil = new Date(now.getTime() + 180_000);
  const claimed = await stockTransaction(async tx => {
    await tx.operationalHeartbeat.upsert({ where: { job }, update: {}, create: { job } });
    const updated = await tx.operationalHeartbeat.updateMany({
      where: { job, OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }] },
      data: { lease, leaseUntil, startedAt: now, result: "RUNNING" },
    });
    return updated.count === 1;
  }, true);
  if (!claimed) return { status: "BUSY" as const, cleanup: 0, refunds: 0 };
  try {
    const paymentsAvailable = process.env.SHOP_DISABLE_PAYMENTS !== "1" && process.env.SHOP_STAGING_FIXTURE !== "1";
    const config = razorpayConfig();
    const clean = paymentsAvailable && !config ? await cleanExpiredReservations() : [];
    let razorpayExpired = 0;
    let razorpayRefunds = 0;
    if (config) {
      const client = razorpayClient(config);
      razorpayExpired = await runRazorpayMaintenance(config, client, now, id => fetchRazorpayRefund(config, client, id));
      const pending = process.env.SHOP_ENABLE_RAZORPAY_TEST_REFUNDS === "1" ? await prisma.refund.findMany({
        where: { source: "RAZORPAY", status: "PENDING", approvedBy: { not: null },
          order: { providerCheckout: { account: config.account, environment: config.environment } },
          OR: [{ retryAfter: null }, { retryAfter: { lte: now } }] },
        select: { id: true }, take: 2, orderBy: { updatedAt: "asc" },
      }) : [];
      razorpayRefunds = pending.length;
      await Promise.all(pending.map(({ id }) => executeRazorpayRefund(config, client, id, now)));
    }
    const candidates = !config && refundExecutionEnabled() ? await prisma.refund.findMany({
      where: { source: "SHOP", status: "PENDING", OR: [{ retryAfter: null }, { retryAfter: { lte: now } }] },
      select: { id: true }, take: 2, orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
    }) : [];
    await Promise.all(candidates.map(candidate => executeRefund(candidate.id, now)));
    const finishedAt = new Date();
    const result = await prisma.operationalHeartbeat.updateMany({ where: { job, lease },
      data: { lease: null, leaseUntil: null, finishedAt, succeededAt: finishedAt, result: "COMPLETED" } });
    if (result.count !== 1) throw new Error("Maintenance lease expired");
    const summary = { status: "COMPLETED" as const, cleanup: clean.length + razorpayExpired, refunds: candidates.length + razorpayRefunds };
    if (clean.some(item => !["TERMINAL", "PAYMENT_PROCESSING"].includes(item.outcome))) {
      logger.warn("commerce_cleanup_requires_attention", { count: clean.length });
    }
    await inspectCommerceHealth(finishedAt).catch(() => logger.warn("commerce_health_observation_failed"));
    return summary;
  } catch {
    await prisma.operationalHeartbeat.updateMany({ where: { job, lease },
      data: { lease: null, leaseUntil: null, finishedAt: new Date(), result: "FAILED" } }).catch(() => {});
    logger.error("commerce_maintenance_failed");
    return { status: "FAILED" as const, cleanup: 0, refunds: 0 };
  }
}
