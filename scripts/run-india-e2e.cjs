const { execFileSync } = require("node:child_process");
const { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");

const directory = mkdtempSync(join(tmpdir(), "shop-india-browser-"));
try {
  const fixtureHome = join(directory, "fixture-home");
  mkdirSync(fixtureHome, { mode: 0o700 });
  const preload = join(directory, "fixture-home.cjs");
  writeFileSync(preload, 'require("node:os").homedir = () => process.env.SHOP_INDIA_E2E_HOME;\n', { mode: 0o600 });
  const paths = ["package.json", "package-lock.json", "tsconfig.json", "prisma7.config.ts", "eslint.config.mjs", "playwright.config.ts",
    "instrumentation.ts", "instrumentation-client.ts", "next.config.mjs", "postcss.config.mjs", "tailwind.config.ts",
    "public", "scripts", "src", "tests"];
  for (const path of paths) cpSync(path, join(directory, path), { recursive: true });
  mkdirSync(join(directory, "prisma"));
  for (const file of readdirSync("prisma").filter(entry => /\.(?:sql|prisma|ts)$/.test(entry))) {
    cpSync(join("prisma", file), join(directory, "prisma", file));
  }
  // A separate dependency tree keeps Turbopack inside the disposable project.
  execFileSync("cp", [process.platform === "darwin" ? "-cR" : "-a", "node_modules", directory]);
  execFileSync(process.execPath, ["node_modules/@playwright/test/cli.js", "test", ...process.argv.slice(2)], {
    cwd: directory, stdio: "inherit", env: { ...process.env, NODE_OPTIONS: `--require=${JSON.stringify(preload)}`,
      SHOP_INDIA_E2E: "1", SHOP_INDIA_E2E_HOME: fixtureHome, SHOP_E2E_ORIGIN: "http://127.0.0.1:3101" },
  });
} finally {
  rmSync(directory, { recursive: true, force: true });
}
