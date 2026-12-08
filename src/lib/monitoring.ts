import * as Sentry from "@sentry/nextjs";
import { logger } from "@/lib/logger";

interface ErrorContext {
  tags?: Record<string, string | number | boolean>;
  extra?: Record<string, unknown>;
  user?: {
    id?: string;
    email?: string;
  };
}

/**
 * Capture an exception in both Sentry (if configured) and internal structured logger
 */
export function captureException(error: unknown, context?: ErrorContext): string {
  const eventId = Sentry.captureException(error, {
    tags: context?.tags,
    extra: context?.extra,
    user: context?.user,
  });

  const message = error instanceof Error ? error.message : String(error);
  logger.error(`[Monitoring Exception] ${message}`, {
    sentryEventId: eventId,
    tags: context?.tags,
    extra: context?.extra,
  }, error instanceof Error ? error : undefined);

  return eventId;
}

/**
 * Capture an informational or warning event in monitoring
 */
export function captureMessage(
  message: string,
  level: "info" | "warning" | "error" = "info",
  context?: ErrorContext
): string {
  const sentryLevel = level === "warning" ? "warning" : level === "error" ? "error" : "info";
  const eventId = Sentry.captureMessage(message, {
    level: sentryLevel,
    tags: context?.tags,
    extra: context?.extra,
    user: context?.user,
  });

  logger.info(`[Monitoring Message] ${message}`, {
    sentryEventId: eventId,
    level,
    tags: context?.tags,
  });

  return eventId;
}

/**
 * Controlled test method for verifying error monitoring connectivity
 * Designed for manual or automated verification without leaving broken state
 */
export function triggerControlledMonitoringTest(reason = "Controlled verification test"): {
  success: boolean;
  eventId: string;
  timestamp: string;
} {
  const testError = new Error(`[SHOP-MONITORING-VERIFICATION] ${reason}`);
  const eventId = captureException(testError, {
    tags: { verification: true, environment: process.env.NODE_ENV || "development" },
    extra: { timestamp: new Date().toISOString() },
  });

  return {
    success: true,
    eventId,
    timestamp: new Date().toISOString(),
  };
}
