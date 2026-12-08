import { prisma } from "@/lib/prisma";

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
  } catch (error) {
    // Non-blocking failure: log to server stdout/stderr
    console.error("[AuditLog Error] Failed to write audit record:", error);
  }
}
