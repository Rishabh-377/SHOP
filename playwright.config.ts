import { defineConfig } from "@playwright/test";

const origin = process.env.SHOP_E2E_ORIGIN;
if (!origin) throw new Error("Run browser verification using npm run test:e2e.");

const razorpay = process.env.SHOP_RAZORPAY_E2E === "1";
const india = process.env.SHOP_INDIA_E2E === "1";
const fixturePreload = india ? process.env.SHOP_INDIA_E2E_PRELOAD : undefined;

export default defineConfig({
  testDir: "./tests",
  testMatch: razorpay ? "**/razorpay.e2e.ts" : india ? "**/india.e2e.ts" : ["**/auth.e2e.ts", "**/00-motion.e2e.ts"],
  outputDir: "./test-results",
  use: {
    baseURL: origin,
    ...(india ? { actionTimeout: 10_000 } : {}),
    launchOptions: { executablePath: process.env.SHOP_E2E_CHROME },
    serviceWorkers: "block",
  },
  workers: 1,
  ...(razorpay ? {} : { webServer: {
    command: india ? "npm run demo:india" : "next start --hostname 127.0.0.1 --port 38547",
    timeout: 180_000,
    ...(fixturePreload ? { env: { NODE_OPTIONS: `--require=${JSON.stringify(fixturePreload)}` } } : {}),
    url: origin,
    reuseExistingServer: false,
  } }),
});
