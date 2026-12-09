const lock = require("../package-lock.json");

if (lock.lockfileVersion !== 3 || !lock.packages) throw new Error("Expected npm lockfile version 3.");
const blocked = [];
for (const [path, pkg] of Object.entries(lock.packages)) {
  if (!path) continue;

  const resolved = URL.canParse(pkg.resolved ?? "") ? new URL(pkg.resolved) : null;
  if (pkg.link || !resolved || resolved.origin !== "https://registry.npmjs.org" ||
      resolved.username || resolved.password || resolved.search || resolved.hash ||
      !resolved.pathname.endsWith(".tgz") ||
      !/^sha512-[A-Za-z0-9+/]+={0,2}$/.test(pkg.integrity ?? "")) {
    blocked.push(path);
  }
}
if (blocked.length) throw new Error(`Unexpected lockfile source or missing SHA-512 integrity: ${blocked.join(", ")}`);
console.log(`Checked ${Object.keys(lock.packages).length - 1} npm registry packages with SHA-512 integrity.`);
