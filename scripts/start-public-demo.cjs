const { createServer } = require("node:http");
const { readdirSync, readFileSync } = require("node:fs");
const { join, relative, sep } = require("node:path");
process.env.NODE_ENV ??= "production";
const { publicDemoBuildPrefix, validatePublicDemo } = require("./public-demo-config.cjs");
const { createRequestGate } = require("./public-demo-http.cjs");
try { validatePublicDemo(); } catch (error) { console.error(error.message); process.exit(1); }
try {
  const buildId = readFileSync(".next/BUILD_ID", "utf8").trim();
  if (!buildId.startsWith(publicDemoBuildPrefix())) throw new Error("Build profile mismatch.");
} catch {
  console.error("Build the matching public demo profile before startup.");
  process.exit(1);
}
const port = process.env.PORT || "3000";
if (!/^\d{1,5}$/.test(port) || +port < 1 || +port > 65535) throw new Error("Invalid PORT.");
const hostname = process.env.SHOP_PUBLIC_DEMO_LOCAL_TEST === "1" ? "127.0.0.1" : "0.0.0.0";
async function main() {
  const next = require("next");
  const app = next({ dev: false, hostname, port: Number(port) });
  await app.prepare();
  const staticRoot = ".next/static";
  const staticFiles = new Set(readdirSync(staticRoot, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile()).map(entry =>
      "/_next/static/" + relative(staticRoot, join(entry.parentPath, entry.name)).split(sep).join("/")));
  const server = createServer({ maxHeaderSize: 16384, requestTimeout: 5000, headersTimeout: 5000,
    keepAliveTimeout: 3000 }, createRequestGate(app.getRequestHandler(), 12, staticFiles));
  server.maxConnections = 128;
  server.maxRequestsPerSocket = 100;
  server.listen(Number(port), hostname, () => console.log("SHOP public demo listening on port " + port));
  for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => {
    server.close(() => { void app.close().finally(() => process.exit(0)); });
    setTimeout(() => process.exit(1), 5000).unref();
  });
}
main().catch(() => { console.error("Public demo startup failed."); process.exitCode = 1; });
