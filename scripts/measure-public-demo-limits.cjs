const { spawn, spawnSync } = require("node:child_process");
const { performance } = require("node:perf_hooks");
const { randomUUID } = require("node:crypto");
const { writeFileSync } = require("node:fs");
const { createServer } = require("node:net");
const catalog = require("./demo-catalog.cjs");
async function measureConstrained(env) {
  if (env.SHOP_PUBLIC_DEMO_LOCAL_TEST !== "1" || env.RENDER || env.VERCEL_ENV) throw new Error("Local fixture required.");
  const socket = createServer();
  await new Promise(resolve => socket.listen(0, "127.0.0.1", resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const origin = "http://127.0.0.1:" + port;
  const child = spawn(process.execPath, ["scripts/start-public-demo.cjs"], { detached: true, stdio: "ignore",
    env: { ...env, PORT: String(port), NEXT_PUBLIC_APP_URL: origin } });
  let stopped = false, exceeded = false, peakRssKiB = 0, exited = false, timer;
  child.on("exit", () => { exited = true; });
  function signal(sig) { try { process.kill(-child.pid, sig); } catch {} }
  function cycle() {
    if (exited || exceeded) return;
    signal(stopped ? "SIGCONT" : "SIGSTOP");
    stopped = !stopped;
    timer = setTimeout(cycle, stopped ? 90 : 10);
  }
  function sample() {
    const r = spawnSync("ps", ["-axo", "pgid=,rss="], { encoding: "utf8" });
    if (r.status !== 0) return;
    const rss = r.stdout.trim().split("\n").map(x => x.trim().split(/\s+/).map(Number))
      .filter(([group]) => group === child.pid).reduce((sum, row) => sum + row[1], 0);
    peakRssKiB = Math.max(peakRssKiB, rss);
    if (rss > 512 * 1024) { exceeded = true; signal("SIGCONT"); signal("SIGTERM"); }
  }
  timer = setTimeout(cycle, 10);
  const sampler = setInterval(sample, 250);
  const started = performance.now();
  try {
    let ready = false;
    for (let i = 0; i < 150 && !exited && !exceeded; i++) {
      try { if ((await fetch(origin + "/api/health", { signal: AbortSignal.timeout(2000) })).ok) { ready = true; break; } } catch {}
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    if (!ready) throw new Error("Constrained server failed to start.");
    const startupMs = Math.round(performance.now() - started);
    const durations = [];
    for (let wave = 0; wave < 3; wave++) {
      await Promise.all(Array.from({ length: 4 }, async () => {
        const start = performance.now();
        const r = await fetch(origin + "/?q=desk", { signal: AbortSignal.timeout(30000) });
        if (!r.ok) throw new Error("Constrained browsing failed.");
        await r.arrayBuffer(); durations.push(Math.round(performance.now() - start));
      }));
    }
    const product = catalog[0][3][0][0].toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const cart = { items: [{ productId: "demo8d1-demo-" + product, quantity: 1 }],
      destination: { country: "IN", state: "27", postalCode: "400001" } };
    async function post(operation, body) {
      const r = await fetch(origin + "/api/public-demo/" + operation, { method: "POST",
        headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error("Constrained simulation failed: " + r.status);
      return r.json();
    }
    const quote = await post("quote", cart);
    await post("checkout", { ...cart, quoteHash: quote.quoteHash, requestId: randomUUID() });
    const images = await Promise.all(Array.from({ length: 20 }, () => fetch(origin + "/demo/backpack.webp")));
    if (images.some(r => !r.ok)) throw new Error("Constrained image delivery failed.");
    await Promise.all(images.map(r => r.arrayBuffer()));
    sample();
    if (exceeded) throw new Error("Sampled RSS exceeded 512 MiB.");
    durations.sort((a,b) => a-b);
    const result = { scope: "macOS process-group duty cycle and sampled RSS watchdog, not a container quota",
      dutyOnMs: 10, dutyOffMs: 90, rssLimitKiB: 524288, peakRssKiB, startupMs,
      pageRequests: durations.length, concurrency: 4, p95PageMs: durations[Math.ceil(durations.length * .95) - 1],
      simulatedCheckout: true, imageRequests: images.length };
    console.log("Constrained demo simulation", JSON.stringify(result));
    if (env.SHOP_PUBLIC_DEMO_LIMIT_METRICS) writeFileSync(env.SHOP_PUBLIC_DEMO_LIMIT_METRICS, JSON.stringify(result, null, 2) + "\n");
    return result;
  } finally {
    clearTimeout(timer); clearInterval(sampler); signal("SIGCONT"); signal("SIGTERM");
  }
}
module.exports = { measureConstrained };
