import { withSentryConfig } from "@sentry/nextjs/config";

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(process.env.SHOP_ENV === "commercial-demo" ? { distDir: ".next-demo" } : {}),
  productionBrowserSourceMaps: false,
  images: process.env.SHOP_ENV === "public-demo" ? {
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

export default withSentryConfig(nextConfig, {
  silent: true,
  sourcemaps: { disable: true },
  telemetry: false,
  release: { create: false, finalize: false },
});
