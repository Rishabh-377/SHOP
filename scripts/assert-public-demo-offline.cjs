// Verification preload. Record denied connections even if the caller handles the exception.
const { Socket } = require("node:net");
const { appendFileSync } = require("node:fs");
const { resolve, sep } = require("node:path");
const evidence = process.env.SHOP_PUBLIC_DEMO_NETWORK_EVIDENCE;
if (!evidence || process.env.SHOP_PUBLIC_DEMO_LOCAL_TEST !== "1" ||
    process.env.SHOP_PUBLIC_DEMO_POSTGRES_VERIFICATION || process.env.RENDER)
  throw new Error("Offline verification requires a bundled loopback fixture.");
const connect = Socket.prototype.connect;
Socket.prototype.connect = function (...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0];
  const worker = process.argv[1] && resolve(process.argv[1]);
  // Turbopack supplies the parent IPC port to its generated Node build worker.
  if (process.env.SHOP_PUBLIC_DEMO_BUILD_IPC === "1" && worker?.startsWith(resolve(".next/build") + sep) &&
      options?.host === "127.0.0.1" && Number.isInteger(options.port) && options.port >= 1024 &&
      String(options.port) === process.argv[2] && new Error().stack?.includes("at createIpc ("))
    return Reflect.apply(connect, this, args);
  appendFileSync(evidence, "blocked socket connection\n");
  throw new Error("Outbound sockets are disabled during bundled demo verification.");
};
