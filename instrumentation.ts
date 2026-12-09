import * as Sentry from "@sentry/nextjs";
import { filterTelemetryBreadcrumb, filterTelemetryEvent, isPrivateTelemetryUrl } from "./src/lib/telemetry-privacy";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    Sentry.init({
      dsn: process.env.SENTRY_DSN,
      environment: process.env.SHOP_ENV || process.env.VERCEL_ENV || process.env.NODE_ENV,
      sendDefaultPii: false,
      beforeBreadcrumb: filterTelemetryBreadcrumb,
      beforeSend: filterTelemetryEvent,
      beforeSendTransaction: filterTelemetryEvent,
      tracesSampleRate: process.env.NODE_ENV === "production" ? 0.1 : 1.0,
      debug: false,
      enabled: !!process.env.SENTRY_DSN,
    });
  }

  if (process.env.NEXT_RUNTIME === "edge") {
    Sentry.init({
      dsn: process.env.SENTRY_DSN,
      environment: process.env.SHOP_ENV || process.env.VERCEL_ENV || process.env.NODE_ENV,
      sendDefaultPii: false,
      beforeBreadcrumb: filterTelemetryBreadcrumb,
      beforeSend: filterTelemetryEvent,
      beforeSendTransaction: filterTelemetryEvent,
      tracesSampleRate: process.env.NODE_ENV === "production" ? 0.1 : 1.0,
      debug: false,
      enabled: !!process.env.SENTRY_DSN,
    });
  }
}

export const onRequestError: typeof Sentry.captureRequestError = (error, request, context) => {
  if (!isPrivateTelemetryUrl(request.path)) Sentry.captureRequestError(error, request, context);
};
