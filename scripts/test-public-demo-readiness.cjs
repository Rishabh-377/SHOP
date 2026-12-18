const { spawn } = require("node:child_process");
const { createServer } = require("node:net");
async function testUnavailableDemo(env) {
  const db = new URL(env.DATABASE_URL);
  if (env.SHOP_PUBLIC_DEMO_LOCAL_TEST !== "1" || env.RENDER || env.VERCEL_ENV || db.hostname !== "127.0.0.1")
    throw new Error("Disposable loopback fixture required.");
  db.port = "1";
  const socket = createServer();
  await new Promise(resolve => socket.listen(0, "127.0.0.1", resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const origin = "http://127.0.0.1:" + port;
  const server = spawn(process.execPath, ["scripts/start-public-demo.cjs"], { stdio: "ignore",
    env: { ...env, DATABASE_URL: db.href, PORT: String(port), NEXT_PUBLIC_APP_URL: origin } });
  let exited = false;
  server.on("exit", () => { exited = true; });
  try {
    let ready = false;
    for (let i = 0; i < 150 && !exited; i++) {
      try { if ((await fetch(origin + "/api/health", { signal: AbortSignal.timeout(1000) })).ok) { ready = true; break; } } catch {}
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    if (!ready) throw new Error("Liveness failed with unavailable database.");
    for (const [path, status] of [["/api/ready", 503], ["/", 503], ["/api/health", 200], ["/demo/backpack.webp", 200]]) {
      const response = await fetch(origin + path, { signal: AbortSignal.timeout(8000) });
      if (response.status !== status) throw new Error("Unexpected unavailable-database status for " + path);
    }
    console.log("Liveness without database and fail-closed readiness verified.");
  } finally {
    server.kill("SIGTERM");
    if (!exited) await new Promise(resolve => { server.once("exit", resolve); setTimeout(resolve, 3000).unref(); });
  }
}
module.exports = { testUnavailableDemo };
