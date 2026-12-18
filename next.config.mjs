import { randomUUID } from "node:crypto";
import demoConfig from "./scripts/public-demo-config.cjs";
import { withSentryConfig } from "@sentry/nextjs/config";

if (demoConfig.publicDemoRequested()) demoConfig.validatePublicDemo();

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(process.env.SHOP_ENV === "commercial-demo" ? { distDir: ".next-demo" } : {}),
  productionBrowserSourceMaps: false,
  ...(demoConfig.publicDemoRequested() ? {
    experimental: { agentUpgrade: false },
    generateBuildId: async () => demoConfig.publicDemoBuildPrefix() + randomUUID(),
  } : {}),
  env: { NEXT_PUBLIC_SHOP_PUBLIC_DEMO: process.env.SHOP_ENV === "public-demo" ? "1" : "0" },
  images: process.env.SHOP_ENV === "public-demo" ? {
    unoptimized: true,
    remotePatterns: [],
    localPatterns: [{ pathname: "/demo/**" }, { pathname: "/_next/static/**" }],
    qualities: [75],
  } : {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
    ],
  },
};

export default demoConfig.publicDemoRequested() ? nextConfig : withSentryConfig(nextConfig, {
  silent: true,
  sourcemaps: { disable: true },
  telemetry: false,
  release: { create: false, finalize: false },
});
