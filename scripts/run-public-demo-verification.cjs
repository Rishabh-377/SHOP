const { spawn, spawnSync } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const { createServer } = require("node:net");
const { performance } = require("node:perf_hooks");
const { writeFileSync, readFileSync, mkdirSync, mkdtempSync, rmSync } = require("node:fs");
const { directUrl } = require("./public-demo-db.cjs");
const { localOperator, createLocalReader } = require("./local-demo-reader.cjs");
const { startLocalPooler } = require("./local-demo-pooler.cjs");
const { testProvisionGuards } = require("./test-public-demo-provision.cjs");
const { auditReader } = require("./public-demo-privileges.cjs");
const { Pool } = require("pg");
const { testUnavailableDemo } = require("./test-public-demo-readiness.cjs");
const { measureBuild } = require("./measure-public-demo-build.cjs");
const { measureConstrained } = require("./measure-public-demo-limits.cjs");
const { join, resolve } = require("node:path");
const { tmpdir } = require("node:os");
const { validatePublicDemo } = require("./public-demo-config.cjs");
const postgres = process.argv.includes("--postgres");
const input = process.env.SHOP_DEMO_DIRECT_DATABASE_URL;
if (process.env.SHOP_PUBLIC_DEMO_LOCAL_TEST !== "1" || process.env.RENDER || process.env.VERCEL_ENV)
  throw new Error("Verification requires an explicitly isolated loopback environment.");
if (postgres) directUrl(input, true);
function run(args, env) {
  const result = spawnSync(process.execPath, args, { env, stdio: "inherit", timeout: 300000 });
  if (result.status !== 0) throw new Error("Verification command failed: " + args.slice(0, 2).join(" "));
}
async function freePort() {
  const socket = createServer();
  await new Promise(resolve => socket.listen(0, "127.0.0.1", resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  return port;
}
async function verifyPostgres() {
  const provision = { ...process.env, SHOP_DEMO_PROVISION: "shop_public_demo",
    SHOP_DEMO_DATABASE_FINGERPRINT: await localOperator() };
  run(["scripts/public-demo-db.cjs"], provision);
  run(["scripts/public-demo-db.cjs"], provision);
  await testProvisionGuards();
  const readerUrl = await createLocalReader();
  const pooler = await startLocalPooler(readerUrl);
  try {
    const probe = new Pool({ connectionString: pooler.url, max: 3, connectionTimeoutMillis: 4000, query_timeout: 5000 });
    try {
      const clients = [];
      try {
        for (let i = 0; i < 3; i++) clients.push(await probe.connect());
        await Promise.all(clients.map(client => auditReader(client)));
        await Promise.all(clients.map(client => client.query("SELECT pg_sleep(0.1)")));
      } finally { clients.forEach(client => client.release()); }
    } finally { await probe.end(); }
    await verifyBrowser(pooler.url);
  } finally { pooler.stop(); }
}
async function verifyBrowser(databaseUrl) {
  const port = await freePort();
  const origin = "http://127.0.0.1:" + port;
  const env = { ...process.env, NODE_ENV: "production", SHOP_ENV: "public-demo", SHOP_PUBLIC_DEMO: "1",
    SHOP_DISABLE_PAYMENTS: "1", NEXT_PUBLIC_SHOP_DISABLE_PAYMENTS: "1", SHOP_MAIL_TRANSPORT: "disabled",
    AUTH_SECRET: randomBytes(48).toString("hex"), NEXT_PUBLIC_APP_URL: origin,
    PORT: String(port), NEXT_TELEMETRY_DISABLED: "1", SHOP_PUBLIC_DEMO_TEST_ORIGIN: origin };
  delete env.SHOP_DEMO_DIRECT_DATABASE_URL;
  delete env.SHOP_DEMO_DATABASE_FINGERPRINT;
  delete env.SHOP_DEMO_PROVISION;
  let evidenceDir;
  if (databaseUrl) {
    env.DATABASE_URL = databaseUrl;
    env.SHOP_PUBLIC_DEMO_POSTGRES_VERIFICATION = "1";
  } else {
    const rejected = spawnSync(process.execPath, ["scripts/start-public-demo.cjs"], {
      env: { ...env, DATABASE_URL: "postgresql://fixture:fixture@127.0.0.1:1/shop_public_demo" },
      encoding: "utf8", timeout: 5000,
    });
    if (rejected.status !== 1 || !rejected.stderr.includes("forbids database credentials"))
      throw new Error("Bundled launcher accepted a database credential.");
    const stale = mkdtempSync(join(tmpdir(), "shop-demo-stale-build-"));
    try {
      mkdirSync(join(stale, ".next"));
      writeFileSync(join(stale, ".next", "BUILD_ID"), "fixture-operational-build");
      const mismatch = spawnSync(process.execPath, [resolve("scripts/start-public-demo.cjs")], {
        cwd: stale, env, encoding: "utf8", timeout: 5000,
      });
      if (mismatch.status !== 1 || !mismatch.stderr.includes("matching public demo profile"))
        throw new Error("Bundled launcher accepted a mismatched build.");
    } finally { rmSync(stale, { recursive: true, force: true }); }
    evidenceDir = mkdtempSync(join(tmpdir(), "shop-bundled-network-"));
    env.SHOP_PUBLIC_DEMO_NETWORK_EVIDENCE = join(evidenceDir, "outbound.log");
    writeFileSync(env.SHOP_PUBLIC_DEMO_NETWORK_EVIDENCE, "", { mode: 0o600 });
  }
  try {
    validatePublicDemo(env);
    // A cold dependency cache can require the pinned Prisma schema-engine binary.
    // Generate source before the offline Next.js build. The bundled environment has no DB or provider credentials.
    run(["node_modules/prisma/build/index.js", "generate", "--config", "prisma.postgresql.config.ts"],
      { ...env, CHECKPOINT_DISABLE: "1" });
    if (evidenceDir) {
      const preload = JSON.stringify(resolve("scripts/assert-public-demo-offline.cjs"));
      env.NODE_OPTIONS = [env.NODE_OPTIONS, "--require " + preload].filter(Boolean).join(" ");
      env.CHECKPOINT_DISABLE = "1";
      delete env.__NEXT_AGENT_UPGRADE;
    }
    const buildEnv = evidenceDir ? { ...env, SHOP_PUBLIC_DEMO_BUILD_IPC: "1" } : env;
    run(["node_modules/next/dist/bin/next", "build", "--turbopack"], buildEnv);
    if (databaseUrl) await testUnavailableDemo(env);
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
        const responses = await Promise.all(Array.from({ length: 12 }, () => fetch(origin + "/?q=desk", { headers: { "x-forwarded-for": "demo-load-test" } }).then(r => { if (!r.ok) throw new Error("Concurrent request failed."); return r.arrayBuffer(); })));
        if (responses.length !== 12) throw new Error("Concurrent requests failed.");
        const sample = memory();
        peakRssKiB = Math.max(peakRssKiB ?? 0, sample?.rss ?? 0);
        peakSampledCpuPercent = Math.max(peakSampledCpuPercent ?? 0, sample?.cpuPercent ?? 0);
      }
      const concurrentMs = Math.round(performance.now() - start);
      const imageStart = performance.now();
      const optimizer = await fetch(origin + "/_next/image?url=%2Fdemo%2Fbackpack.webp&w=640&q=75");
      if (optimizer.status !== 404) throw new Error("Image optimizer was accessible.");
      const images = await Promise.all(Array.from({ length: 24 }, () => fetch(origin + "/demo/backpack.webp")));
      if (images.some(r => !r.ok || !r.headers.get("content-type")?.startsWith("image/"))) throw new Error("Bundled image delivery failed.");
      const imageBytes = (await images[0].arrayBuffer()).byteLength;
      await Promise.all(images.slice(1).map(r => r.arrayBuffer()));
      const measurements = { scope: "local production build, process-tree RSS in KiB, shared pages may be counted twice",
        startupMs, idleRssKiB, peakRssKiB, peakSampledCpuPercent, concurrentRequests: 36, concurrency: 12, concurrentMs,
        imageMs: Math.round(performance.now() - imageStart), imageBytes };
      console.log("Public demo measurements", JSON.stringify(measurements));
      if (process.env.SHOP_PUBLIC_DEMO_METRICS) writeFileSync(process.env.SHOP_PUBLIC_DEMO_METRICS, JSON.stringify(measurements, null, 2) + "\n");
      run(["scripts/verify-public-demo-browser.cjs"], { ...env, NODE_OPTIONS: process.env.NODE_OPTIONS });
      // Connection admission and idle socket shutdown can race under CI load.
      // Retry transport failures only. Every HTTP response still counts toward the assertion.
      async function rateProbe() {
        for (let attempt = 0; ; attempt++) {
          try {
            const response = await fetch(origin + "/demo/merchant", {
              headers: { "x-forwarded-for": "demo-rate-test", connection: "close" },
              signal: AbortSignal.timeout(10000),
            });
            await response.arrayBuffer();
            return response.status;
          } catch (error) {
            if (attempt >= 2) throw error;
            await new Promise(resolve => setTimeout(resolve, 50 * (attempt + 1)));
          }
        }
      }
      const responses = [];
      for (let wave = 0; wave < 22; wave++) {
        responses.push(...await Promise.all(Array.from({ length: 6 }, rateProbe)));
      }
      if (!responses.includes(429) || responses.some(status => ![200, 429, 503].includes(status)))
        throw new Error("Dynamic demo rate limit verification failed.");
      console.log("Dynamic demo rate limit verified.");
      if (process.env.SHOP_PUBLIC_DEMO_SIMULATE_LIMITS === "1") await measureConstrained(env);
    } finally {
      server.kill("SIGTERM");
      if (!exited) await new Promise(resolve => { server.once("exit", resolve); setTimeout(resolve, 3000).unref(); });
    }
    if (process.env.SHOP_PUBLIC_DEMO_MEASURE_BUILD === "1") await measureBuild(buildEnv);
    if (evidenceDir) {
      if (readFileSync(env.SHOP_PUBLIC_DEMO_NETWORK_EVIDENCE, "utf8"))
        throw new Error("The bundled build or server attempted an outbound network connection.");
      console.log("Bundled build and runtime used no database or provider connections. No socket attempts outside Turbopack build IPC.");
    }
  } finally { if (evidenceDir) rmSync(evidenceDir, { recursive: true, force: true }); }
}
(postgres ? verifyPostgres() : verifyBrowser()).catch(error => { console.error(error.message); process.exitCode = 1; });
