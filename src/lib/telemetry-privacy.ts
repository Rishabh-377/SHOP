import type { Breadcrumb } from "@sentry/nextjs";

interface TelemetryEvent {
  type?: string;
  request?: { url?: string };
  transaction?: string;
  breadcrumbs?: Breadcrumb[];
}

const privatePath = /^\/(?:checkout|account|orders|wishlist|login|register|verify-email|reset-password|forgot-password|api\/(?:checkout|webhooks\/stripe|internal\/(?:reservations|commerce))|admin\/(?:orders|login|refunds|returns|reconciliation))(?:\/|$)/;

export function isPrivateTelemetryUrl(value: unknown): boolean {
  if (typeof value !== "string") return false;
  if (/payment_intent_client_secret=|_secret_/i.test(value)) return true;
  try {
    return privatePath.test(new URL(value.replace(/^[A-Z]+ /, ""), "http://localhost").pathname);
  } catch {
    return false;
  }
}

export function filterTelemetryBreadcrumb(breadcrumb: Breadcrumb) {
  const { message, data } = breadcrumb;
  return [message, data?.url, data?.from, data?.to].some(isPrivateTelemetryUrl) ? null : breadcrumb;
}

export function filterTelemetryEvent<Event extends TelemetryEvent>(event: Event): Event | null {
  if (isPrivateTelemetryUrl(event.request?.url) || isPrivateTelemetryUrl(event.transaction)) return null;
  if (!event.breadcrumbs) return event;
  return { ...event, breadcrumbs: event.breadcrumbs.filter((crumb) => filterTelemetryBreadcrumb(crumb) !== null) };
}
