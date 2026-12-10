import { afterEach, beforeEach, expect, it, vi } from "vitest";

const sentry = vi.hoisted(() => ({
  init: vi.fn(),
  captureRequestError: vi.fn(),
  captureRouterTransitionStart: vi.fn(),
}));

vi.mock("@sentry/nextjs", () => sentry);

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("initializes browser telemetry only with a public DSN and drops private page events", async () => {
  vi.stubEnv("SENTRY_DSN", "fixture-server-only");
  vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "");
  await import("../../instrumentation-client");
  expect(sentry.init).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false, sendDefaultPii: false }));

  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "fixture-public");
  vi.stubGlobal("window", { location: { href: "http://localhost/orders/private-fixture-order" } });
  const { onRouterTransitionStart } = await import("../../instrumentation-client");
  const [options] = sentry.init.mock.lastCall ?? [];
  expect(options).toMatchObject({ dsn: "fixture-public", enabled: true, sendDefaultPii: false });
  expect(onRouterTransitionStart).toBe(sentry.captureRouterTransitionStart);
  expect(options.beforeSend({ request: { url: "/" } })).toBeNull();
  expect(options.beforeSendTransaction({ transaction: "GET /" })).toBeNull();

  window.location.href = "http://localhost/";
  const events = { request: { url: "/" }, breadcrumbs: [
    { data: { to: "/account" } }, { data: { to: "/products" } },
  ] };
  expect(options.beforeSend(events)).toEqual({ ...events, breadcrumbs: [events.breadcrumbs[1]] });
});

it("restricts server request error capture and filters private transactions", async () => {
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  vi.stubEnv("SENTRY_DSN", "fixture-server-only");
  const { register, onRequestError } = await import("../../instrumentation");
  await register();
  const [options] = sentry.init.mock.lastCall ?? [];
  expect(options).toMatchObject({ enabled: true, sendDefaultPii: false });
  expect(options.beforeSend({ request: { url: "/reset-password" } })).toBeNull();
  expect(options.beforeSendTransaction({ transaction: "GET /admin/refunds" })).toBeNull();

  const error = new Error("synthetic server failure");
  const request = { method: "GET", headers: {}, path: "/orders/fixture/status" };
  const context = { routerKind: "App Router", routePath: "/orders/[id]/status", routeType: "route" } as const;
  onRequestError(error, request, context);
  expect(sentry.captureRequestError).not.toHaveBeenCalled();
  const publicRequest = { ...request, path: "/products/fixture" };
  onRequestError(error, publicRequest, { ...context, routePath: "/products/[id]" });
  expect(sentry.captureRequestError).toHaveBeenCalledExactlyOnceWith(error, publicRequest, { ...context, routePath: "/products/[id]" });
});
