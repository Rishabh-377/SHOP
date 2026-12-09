export function localCommercialDemo() {
  return process.env.SHOP_ENV === "commercial-demo" && process.env.SHOP_DISABLE_PAYMENTS === "1" &&
    !process.env.VERCEL_ENV && process.env.NEXT_PUBLIC_APP_URL === "http://127.0.0.1:3100" &&
    process.env.DATABASE_URL === "file:./commercial-demo.db";
}
