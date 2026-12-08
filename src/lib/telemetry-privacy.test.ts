import { expect, it } from "vitest";
import { filterTelemetryEvent, isPrivateTelemetryUrl } from "./telemetry-privacy";

it("withholds private payment and account request URLs from external error and trace reporting", () => {
  for (const url of [
    "/checkout/success?payment_intent_client_secret=fixture",
    "GET /orders/order-fixture/status",
    "https://shop.example.test/api/webhooks/stripe",
    "/api/internal/reservations/cleanup",
    "/admin/orders",
    "/account",
  ]) {
    expect(isPrivateTelemetryUrl(url)).toBe(true);
    expect(filterTelemetryEvent({ type: undefined, request: { url } })).toBeNull();
    expect(filterTelemetryEvent({ type: "transaction", transaction: url })).toBeNull();
  }
});

it("discards checkout breadcrumbs from events on other pages", () => {
  const safe = { category: "navigation", data: { to: "/products" } };
  const unsafe = { category: "navigation", data: { from: "/checkout/success" } };
  expect(filterTelemetryEvent({ type: undefined, request: { url: "/" }, breadcrumbs: [unsafe, safe] }))
    .toMatchObject({ breadcrumbs: [safe] });
});
