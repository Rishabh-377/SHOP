const { isPublicDemoAsset } = require("./public-demo-config.cjs");
// Keep the slot until the response ends, including streaming server rendering.
function createRequestGate(handler, maxActive = 12, staticFiles = new Set()) {
  let active = 0;
  return (request, response) => {
    let path;
    try { path = new URL(request.url, "http://localhost").pathname; }
    catch { response.writeHead(400).end(); return; }
    if (path === "/favicon.ico") { response.writeHead(404).end(); return; }
    let frameworkAsset = false;
    if (path.startsWith("/_next/static/")) {
      try { frameworkAsset = staticFiles.has(decodeURIComponent(path)); } catch {}
      if (!frameworkAsset) { response.writeHead(404).end(); return; }
    }
    const staticRead = ["GET", "HEAD"].includes(request.method) &&
      (frameworkAsset || isPublicDemoAsset(path) || path === "/api/health");
    if (!staticRead && active >= maxActive) {
      const api = path.startsWith("/api/");
      response.writeHead(503, { "Retry-After": "1", "Cache-Control": "no-store",
        "Content-Type": api ? "application/json" : "text/plain", "Connection": "close" })
        .end(api ? JSON.stringify({ error: "Demo temporarily busy." }) : "Demo temporarily busy.");
      return;
    }
    if (!staticRead) {
      active++;
      let released = false;
      const release = () => { if (!released) { released = true; active--; } };
      response.once("finish", release);
      response.once("close", release);
    }
    const deadline = setTimeout(() => response.destroy(), 30000);
    deadline.unref();
    const clear = () => clearTimeout(deadline);
    response.once("finish", clear);
    response.once("close", clear);
    Promise.resolve().then(() => handler(request, response)).catch(() => {
      if (!response.headersSent) response.writeHead(503, { "Cache-Control": "no-store" }).end("Demo temporarily unavailable.");
      else response.destroy();
    });
  };
}
module.exports = { createRequestGate };
