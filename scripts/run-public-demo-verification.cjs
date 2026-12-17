const { spawn, spawnSync } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const { createServer } = require("node:net");
const { performance } = require("node:perf_hooks");
const { writeFileSync } = require("node:fs");
const { directUrl } = require("./public-demo-db.cjs");
const input = process.env.SHOP_DEMO_DIRECT_DATABASE_URL;
if (process.env.SHOP_PUBLIC_DEMO_LOCAL_TEST !== "1" || process.env.RENDER || process.env.VERCEL_ENV)
  throw new Error("Verification requires an explicitly disposable local database.");
directUrl(input, true);
function run(args, env) {
  const result = spawnSync(process.execPath, args, { env, stdio: "inherit" });
  if (result.status !== 0) throw new Error("Verification command failed: " + args.slice(0, 2).join(" "));
}
async function freePort() {
  const socket = createServer();
  await new Promise(resolve => socket.listen(0, "127.0.0.1", resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  return port;
}
async function main() {
  const port = await freePort();
  const origin = "http://127.0.0.1:" + port;
  const env = { ...process.env, NODE_ENV: "production", SHOP_ENV: "public-demo", SHOP_PUBLIC_DEMO: "1",
    SHOP_DISABLE_PAYMENTS: "1", NEXT_PUBLIC_SHOP_DISABLE_PAYMENTS: "1", SHOP_MAIL_TRANSPORT: "disabled",
    DATABASE_URL: input, AUTH_SECRET: randomBytes(48).toString("hex"), NEXT_PUBLIC_APP_URL: origin,
    SHOP_DEMO_PROVISION: "shop_public_demo", PORT: String(port), NEXT_TELEMETRY_DISABLED: "1",
    SHOP_PUBLIC_DEMO_TEST_ORIGIN: origin };
  run(["scripts/public-demo-db.cjs"], env);
  run(["scripts/public-demo-db.cjs"], env);
  delete env.SHOP_DEMO_DIRECT_DATABASE_URL;
  delete env.SHOP_DEMO_PROVISION;
  run(["node_modules/prisma/build/index.js", "generate", "--config", "prisma.postgresql.config.ts"], env);
  run(["node_modules/next/dist/bin/next", "build", "--turbopack"], env);
  const started = performance.now();
  const server = spawn(process.execPath, ["scripts/start-public-demo.cjs"], { env, stdio: "inherit" });
  let exited = false;
  server.on("exit", () => { exited = true; });
  function memory() {
    const result = spawnSync("ps", ["-axo", "pid=,ppid=,rss=,%cpu="], { encoding: "utf8" });
    if (result.status !== 0) return null;
    const rows = result.stdout.trim().split("\n").map(line => line.trim().split(/\s+/).map(Number));
    const ids = new Set([server.pid]);
    for (let i = 0; i < 5; i++) for (const [pid, ppid] of rows) if (ids.has(ppid)) ids.add(pid);
    return rows.filter(([pid]) => ids.has(pid)).reduce((sum, row) => ({
      rss: sum.rss + row[2], cpuPercent: sum.cpuPercent + row[3],
    }), { rss: 0, cpuPercent: 0 });
  }
  try {
    let ready = false;
    for (let i = 0; i < 150 && !exited; i++) {
      try { if ((await fetch(origin + "/api/ready")).ok) { ready = true; break; } } catch {}
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    if (!ready) throw new Error("Demo readiness failed.");
    const startupMs = Math.round(performance.now() - started);
    const idleSample = memory();
    const idleRssKiB = idleSample?.rss ?? null;
    const start = performance.now();
    let peakRssKiB = idleRssKiB;
    let peakSampledCpuPercent = idleSample?.cpuPercent ?? null;
    for (let wave = 0; wave < 3; wave++) {
      const responses = await Promise.all(Array.from({ length: 12 }, () => fetch(origin + "/?q=desk").then(r => { if (!r.ok) throw new Error("Concurrent request failed."); return r.arrayBuffer(); })));
      if (responses.length !== 12) throw new Error("Concurrent requests failed.");
      const sample = memory();
      peakRssKiB = Math.max(peakRssKiB ?? 0, sample?.rss ?? 0);
      peakSampledCpuPercent = Math.max(peakSampledCpuPercent ?? 0, sample?.cpuPercent ?? 0);
    }
    const concurrentMs = Math.round(performance.now() - start);
    const imageStart = performance.now();
    const image = await fetch(origin + "/_next/image?url=%2Fdemo%2Fbackpack.webp&w=640&q=75");
    if (!image.ok || !image.headers.get("content-type")?.startsWith("image/")) throw new Error("Image delivery failed.");
    const imageBytes = (await image.arrayBuffer()).byteLength;
    const measurements = { scope: "local production build, process-tree RSS in KiB, shared pages may be counted twice",
      startupMs, idleRssKiB, peakRssKiB, peakSampledCpuPercent, concurrentRequests: 36, concurrency: 12, concurrentMs,
      imageMs: Math.round(performance.now() - imageStart), imageBytes };
    console.log("Public demo measurements", JSON.stringify(measurements));
    if (process.env.SHOP_PUBLIC_DEMO_METRICS) writeFileSync(process.env.SHOP_PUBLIC_DEMO_METRICS, JSON.stringify(measurements, null, 2) + "\n");
    run(["scripts/verify-public-demo-browser.cjs"], env);
  } finally { server.kill("SIGTERM"); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
