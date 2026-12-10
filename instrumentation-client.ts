import * as Sentry from "@sentry/nextjs";
import { filterTelemetryBreadcrumb, filterTelemetryEvent, isPrivateTelemetryUrl } from "./src/lib/telemetry-privacy";

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NEXT_PUBLIC_SHOP_ENV || process.env.NEXT_PUBLIC_VERCEL_ENV || process.env.NODE_ENV,
  sendDefaultPii: false,
  beforeBreadcrumb: filterTelemetryBreadcrumb,
  beforeSend: (event) => isPrivateTelemetryUrl(window.location.href) ? null : filterTelemetryEvent(event),
  beforeSendTransaction: (event) => isPrivateTelemetryUrl(window.location.href) ? null : filterTelemetryEvent(event),
  tracesSampleRate: process.env.NODE_ENV === "production" ? 0.1 : 1.0,
  debug: false,
  enabled: !!(process.env.NEXT_PUBLIC_SENTRY_DSN),
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
