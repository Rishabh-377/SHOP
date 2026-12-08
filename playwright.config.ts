import { defineConfig } from "@playwright/test";

const origin = process.env.SHOP_E2E_ORIGIN;
if (!origin) throw new Error("Run browser verification using npm run test:e2e.");

export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.e2e.ts",
  outputDir: "./test-results",
  use: {
    baseURL: origin,
    launchOptions: { executablePath: process.env.SHOP_E2E_CHROME },
    serviceWorkers: "block",
  },
  webServer: {
    command: "next start --hostname 127.0.0.1 --port 38547",
    url: origin,
    reuseExistingServer: false,
  },
});
