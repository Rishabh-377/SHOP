// Starts a disposable transaction-pooling proxy for loopback verification.
const { spawn } = require("node:child_process");
const { mkdtempSync, writeFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const net = require("node:net");
async function freePort() {
  const s = net.createServer();
  await new Promise(resolve => s.listen(0, "127.0.0.1", resolve));
  const port = s.address().port;
  await new Promise(resolve => s.close(resolve));
  return port;
}
async function startLocalPooler(readerUrl) {
  if (process.env.SHOP_PUBLIC_DEMO_LOCAL_TEST !== "1" || process.env.RENDER || process.env.VERCEL_ENV)
    throw new Error("Local disposable verification only.");
  const binary = process.env.SHOP_DEMO_TEST_PGBOUNCER;
  if (!binary) return { url: readerUrl, stop() {} };
  const target = new URL(readerUrl);
  if (!["127.0.0.1", "localhost"].includes(target.hostname)) throw new Error("Loopback only.");
  const dir = mkdtempSync(join(tmpdir(), "shop-demo-pooler-"));
  const port = await freePort();
  const name = decodeURIComponent(target.username), password = decodeURIComponent(target.password);
  if (!/^shop_demo_reader_[a-f0-9]+$/.test(name) || !/^[a-f0-9]+$/.test(password))
    throw new Error("Unexpected disposable reader.");
  writeFileSync(join(dir, "users"), '"' + name + '" "' + password + '"\n', { mode: 0o600 });
  writeFileSync(join(dir, "pool.ini"), `[databases]
shop_public_demo = host=127.0.0.1 port=${target.port || 5432} dbname=shop_public_demo
[pgbouncer]
listen_addr = 127.0.0.1
listen_port = ${port}
unix_socket_dir = ${dir}
auth_type = trust
auth_file = ${dir}/users
pool_mode = transaction
default_pool_size = 3
max_client_conn = 30
server_tls_sslmode = disable
ignore_startup_parameters = extra_float_digits
pidfile = ${dir}/pid
`, { mode: 0o600 });
  const child = spawn(binary, ["-q", join(dir, "pool.ini")], { stdio: "ignore" });
  let failed = false;
  child.on("error", () => { failed = true; });
  child.on("exit", () => { failed = true; });
  function stop() { child.kill("SIGINT"); rmSync(dir, { recursive: true, force: true }); }
  for (let i = 0; i < 100 && !failed; i++) {
    const open = await new Promise(resolve => {
      const socket = net.connect(port, "127.0.0.1");
      socket.once("connect", () => { socket.destroy(); resolve(true); });
      socket.once("error", () => resolve(false));
    });
    if (open) { target.port = String(port); return { url: target.href, stop }; }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  stop();
  throw new Error("Disposable transaction pooler failed to start.");
}
module.exports = { startLocalPooler };
