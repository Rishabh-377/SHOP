const { spawn, spawnSync } = require("node:child_process");
const { performance } = require("node:perf_hooks");
const { writeFileSync } = require("node:fs");
async function measureBuild(env) {
  if (env.SHOP_PUBLIC_DEMO_LOCAL_TEST !== "1" || env.RENDER || env.VERCEL_ENV) throw new Error("Local fixture required.");
  const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "build", "--turbopack"], {
    detached: true, stdio: "ignore", env });
  let peakRssKiB = 0, reason = null, cycleTimer, stopped = false, done = false;
  const start = performance.now();
  const finished = new Promise(resolve => {
    child.once("exit", (code, signal) => { done = true; resolve({ code, signal }); });
    child.once("error", () => { done = true; resolve({ code: null, signal: "spawn-error" }); });
  });
  function tree() {
    const ps = spawnSync("ps", ["-axo", "pid=,ppid=,rss="], { encoding: "utf8" });
    const rows = ps.status === 0 ? ps.stdout.trim().split("\n").map(x => x.trim().split(/\s+/).map(Number)) : [];
    const ids = new Set([child.pid]);
    for (let i = 0; i < 20; i++) for (const [pid, parent] of rows) if (ids.has(parent)) ids.add(pid);
    return rows.filter(([pid]) => ids.has(pid));
  }
  function signal(rows, sig) {
    for (const [pid] of [...rows].reverse()) if (pid > 1 && pid !== process.pid) {
      try { process.kill(pid, sig); } catch {}
    }
  }
  function cycle() {
    if (done || reason) return;
    signal(tree(), stopped ? "SIGCONT" : "SIGSTOP");
    stopped = !stopped;
    cycleTimer = setTimeout(cycle, stopped ? 90 : 10);
  }
  function sample() {
    if (done || reason) return;
    const rows = tree();
    const rss = rows.reduce((sum, row) => sum + row[2], 0);
    peakRssKiB = Math.max(peakRssKiB, rss);
    if (rss > 524288) reason = "sampled-rss-limit";
    else if (performance.now() - start > 60000) reason = "time-limit";
    if (reason) { signal(rows, "SIGCONT"); signal(rows, "SIGKILL"); }
  }
  cycleTimer = setTimeout(cycle, 10);
  const sampler = setInterval(sample, 250);
  try {
    const exit = await finished;
    const result = { scope: "local build process-tree duty cycle and sampled RSS watchdog, not a container quota",
      dutyOnMs: 10, dutyOffMs: 90, rssLimitKiB: 524288, peakRssKiB, elapsedMs: Math.round(performance.now() - start),
      outcome: reason ?? (exit.code === 0 ? "passed" : "build-failed"), exitCode: exit.code, signal: exit.signal };
    console.log("Constrained build measurement", JSON.stringify(result));
    if (env.SHOP_PUBLIC_DEMO_BUILD_METRICS) writeFileSync(env.SHOP_PUBLIC_DEMO_BUILD_METRICS, JSON.stringify(result, null, 2) + "\n");
    return result;
  } finally {
    clearTimeout(cycleTimer); clearInterval(sampler);
    if (!done) { const rows = tree(); signal(rows, "SIGCONT"); signal(rows, "SIGKILL"); }
  }
}
module.exports = { measureBuild };
