import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";

export interface LogAuditParams {
  userId?: string;
  userEmail?: string;
  action: string;
  targetId?: string;
  details?: Record<string, unknown> | string;
  ipAddress?: string;
}

/**
 * Record an administrative event to the database audit log
 */
export async function logAuditEvent(params: LogAuditParams) {
  try {
    const detailsStr =
      typeof params.details === "object"
        ? JSON.stringify(params.details)
        : params.details;

    await prisma.auditLog.create({
      data: {
        userId: params.userId,
        userEmail: params.userEmail,
        action: params.action,
        targetId: params.targetId,
        details: detailsStr,
        ipAddress: params.ipAddress,
      },
    });
  } catch {
    logger.error("audit_write_failed", { action: params.action });
  }
}
