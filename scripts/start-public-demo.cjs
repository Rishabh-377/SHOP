const { spawn } = require("node:child_process");
process.env.NODE_ENV ??= "production";
const { validatePublicDemo } = require("./public-demo-config.cjs");
try { validatePublicDemo(); } catch (error) { console.error(error.message); process.exit(1); }
const port = process.env.PORT || "3000";
if (!/^\d{1,5}$/.test(port) || +port < 1 || +port > 65535) throw new Error("Invalid PORT.");
const child = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "start", "--hostname", process.env.SHOP_PUBLIC_DEMO_LOCAL_TEST === "1" ? "127.0.0.1" : "0.0.0.0", "--port", port], { stdio: "inherit", env: process.env });
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => child.kill(signal));
child.on("exit", code => process.exit(code ?? 1));
