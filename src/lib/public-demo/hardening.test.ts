import { describe, expect, it, vi, afterEach } from "vitest";
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { isPublicDemoAsset, publicDemoPathAllowed } from "../../../scripts/public-demo-config.cjs";
import { readDemoRequest } from "./security";

const { createWorkGate } = require("../../../scripts/public-demo-work.cjs") as {
  createWorkGate: (active: number, queued: number, wait: number) => <T>(operation: () => Promise<T>) => Promise<T>;
};
afterEach(() => vi.unstubAllEnvs());
describe("public demo resource boundaries", () => {
  it("only exempts bundled image paths and denies the optimizer", () => {
    expect(isPublicDemoAsset("/demo/backpack.webp")).toBe(true);
    for (const path of ["/demo/merchant", "/demo/brand", "/demo/orders", "/demo/a.svg", "/demo/a.webp/extra", "/_next/image"]) {
      expect(isPublicDemoAsset(path)).toBe(false);
    }
    expect(publicDemoPathAllowed("/_next/image", "GET")).toBe(false);
    expect(publicDemoPathAllowed("/demo/missing.webp", "GET")).toBe(false);
    const manifest = JSON.parse(readFileSync("scripts/public-demo-assets.json", "utf8"));
    expect(manifest).toEqual(readdirSync("public/demo").filter(name => name.endsWith(".webp")).sort());
    expect(publicDemoPathAllowed("/demo/merchant", "GET")).toBe(true);
  });
  it("limits active and queued work and releases after errors", async () => {
    const run = createWorkGate(1, 1, 100);
    let release!: () => void;
    const first = run(() => new Promise<void>(resolve => { release = resolve; }));
    await Promise.resolve();
    const second = run(async () => "second");
    await expect(run(async () => "overflow")).rejects.toThrow("capacity");
    release();
    await first;
    await expect(second).resolves.toBe("second");
    await expect(run(async () => { throw new Error("failure"); })).rejects.toThrow("failure");
    await expect(run(async () => "recovered")).resolves.toBe("recovered");
  });
  it("expires queued work without executing it", async () => {
    const run = createWorkGate(1, 1, 10);
    let release!: () => void;
    const first = run(() => new Promise<void>(resolve => { release = resolve; }));
    await Promise.resolve();
    const operation = vi.fn(async () => true);
    await expect(run(operation)).rejects.toThrow("timed out");
    expect(operation).not.toHaveBeenCalled();
    release();
    await first;
  });
  it("cancels a slow request body within a bounded time", async () => {
    const env = { NODE_ENV: "production", SHOP_ENV: "public-demo", SHOP_PUBLIC_DEMO: "1",
      SHOP_DISABLE_PAYMENTS: "1", NEXT_PUBLIC_SHOP_DISABLE_PAYMENTS: "1", SHOP_MAIL_TRANSPORT: "disabled",
      SHOP_PUBLIC_DEMO_LOCAL_TEST: "1", DATABASE_URL: "postgresql://fixture:fixture@127.0.0.1:5432/shop_public_demo",
      NEXT_PUBLIC_APP_URL: "http://127.0.0.1:3000", AUTH_SECRET: randomBytes(48).toString("hex") };
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    const cancel = vi.fn();
    const body = new ReadableStream({ cancel });
    const request = new Request("http://127.0.0.1:3000/api/public-demo/checkout", {
      method: "POST", headers: { origin: env.NEXT_PUBLIC_APP_URL, "content-type": "application/json" },
      body, duplex: "half",
    } as RequestInit);
    await expect(readDemoRequest(request, 20)).rejects.toMatchObject({ status: 408 });
    expect(cancel).toHaveBeenCalled();
  });
});

describe("public demo HTTP request gate", () => {
  it("holds slots through streaming responses and releases once on close or finish", async () => {
    const { EventEmitter } = await import("node:events");
    class Reply extends EventEmitter {
      status = 0;
      writeHead(status: number) { this.status = status; return this; }
      end() { this.emit("finish"); return this; }
      destroy() { this.emit("close"); }
    }
    const { createRequestGate } = require("../../../scripts/public-demo-http.cjs") as {
      createRequestGate: (handler: () => Promise<void>, max: number) =>
        (request: { url: string; method: string }, response: Reply) => void;
    };
    const handler = vi.fn(async () => {});
    const gate = createRequestGate(handler, 1);
    const request = { url: "/demo/merchant", method: "GET" };
    const first = new Reply(), busy = new Reply(), next = new Reply(), health = new Reply();
    gate(request, first);
    gate(request, busy);
    gate({ url: "/api/health", method: "GET" }, health);
    expect(busy.status).toBe(503);
    first.emit("finish");
    first.emit("close");
    gate(request, next);
    expect(next.status).toBe(0);
    next.emit("close");
    health.emit("finish");
    await Promise.resolve();
    expect(handler).toHaveBeenCalledTimes(3);
  });
});
