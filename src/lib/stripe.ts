import Stripe from "stripe";

if (!process.env.STRIPE_SECRET_KEY && process.env.NODE_ENV === "production" && process.env.SHOP_ENV !== "public-demo") {
  throw new Error("STRIPE_SECRET_KEY must be set in production");
}

const stripeSecretKey = process.env.STRIPE_SECRET_KEY || "sk_test_dev_placeholder";
const offlineStaging = process.env.SHOP_ENV === "local-staging" && process.env.SHOP_STAGING_FIXTURE === "1";

export const stripe = new Stripe(stripeSecretKey, {
  apiVersion: "2025-01-27.acacia" as any,
  typescript: true,
  ...(offlineStaging || process.env.SHOP_ENV === "razorpay-sandbox" || process.env.SHOP_DISABLE_PAYMENTS === "1"
    ? { host: "127.0.0.1", port: 1, protocol: "http", maxNetworkRetries: 0 } : {}),
});
