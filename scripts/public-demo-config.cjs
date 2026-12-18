const forbidden = [
  "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY",
  "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET", "RAZORPAY_ACCOUNT_ID",
  "SHOP_MAIL_ENDPOINT", "SHOP_MAIL_AUTH_TOKEN", "SHOP_MAIL_FROM", "SHOP_MAIL_CAPTURE_DIRECTORY",
  "SENTRY_AUTH_TOKEN", "SENTRY_DSN", "NEXT_PUBLIC_SENTRY_DSN", "SHOP_OPERATIONS_TOKEN", "STOCK_CLEANUP_TOKEN",
  "SHOP_MFA_KEYS", "SHOP_MFA_ACTIVE_KEY", "SHOP_DEMO_DIRECT_DATABASE_URL", "SHOP_DEMO_PROVISION", "SHOP_DEMO_DATABASE_FINGERPRINT", "SHOP_DEMO_READER_DATABASE_URL",
];
function publicDemoRequested(env = process.env) {
  return env.SHOP_ENV === "public-demo" || Boolean(env.SHOP_PUBLIC_DEMO && env.SHOP_PUBLIC_DEMO !== "0");
}
function postgresDemoVerification(env = process.env) {
  return env.SHOP_PUBLIC_DEMO_POSTGRES_VERIFICATION === "1";
}
function bundledPublicDemo(env = process.env) {
  return publicDemoRequested(env) && !postgresDemoVerification(env);
}
function publicDemoBuildPrefix(env = process.env) {
  return postgresDemoVerification(env) ? "shop-reader-" : "shop-bundled-";
}
const databaseCredentials = /^(?:DATABASE(?:_.*)?|(?:DIRECT|SHADOW|PRISMA)_DATABASE_URL|DIRECT_URL|(?:POSTGRES|PG|NEON|SUPABASE)(?:_|[A-Z])[^ ]*)$/i;
function validatePublicDemo(env = process.env) {
  if (env.SHOP_ENV !== "public-demo" || env.SHOP_PUBLIC_DEMO !== "1" ||
      env.SHOP_DISABLE_PAYMENTS !== "1" || env.SHOP_MAIL_TRANSPORT !== "disabled" ||
      env.NEXT_PUBLIC_SHOP_DISABLE_PAYMENTS !== "1" || env.NODE_ENV !== "production")
    throw new Error("Public demo requires production mode and explicit disabled payments and mail.");
  if (forbidden.some(key => Boolean(env[key])) || env.SHOP_ENABLE_RAZORPAY_TEST_PAYMENTS === "1" ||
      env.SHOP_PRIVATE_DEMO_MAIL === "1" || env.SHOP_ENABLE_STRIPE_TEST_REFUNDS === "1" ||
      env.SHOP_ENABLE_RAZORPAY_TEST_REFUNDS === "1" || env.NEXT_PUBLIC_SHOP_RAZORPAY_SANDBOX === "1" || env.VERCEL_ENV || env.NEXT_PUBLIC_VERCEL_ENV)
    throw new Error("Public demo forbids provider credentials and operational integrations.");
  const local = env.SHOP_PUBLIC_DEMO_LOCAL_TEST === "1";
  if (local && (env.RENDER || env.RENDER_EXTERNAL_URL)) throw new Error("Local test mode is forbidden on Render.");
  const postgres = postgresDemoVerification(env);
  if (env.SHOP_PUBLIC_DEMO_POSTGRES_VERIFICATION && (!postgres || !local || env.RENDER || env.RENDER_EXTERNAL_URL))
    throw new Error("PostgreSQL verification is restricted to a disposable local fixture.");
  if (Object.keys(env).some(key => env[key] && databaseCredentials.test(key) && !(postgres && key === "DATABASE_URL")))
    throw new Error("Bundled public demo forbids database credentials.");
  let origin;
  try { origin = new URL(env.NEXT_PUBLIC_APP_URL); }
  catch { throw new Error("Public demo origin must be configured."); }
  const loopback = host => ["127.0.0.1", "localhost", "[::1]"].includes(host);
  if (postgres) {
    let db;
    try { db = new URL(env.DATABASE_URL); }
    catch { throw new Error("PostgreSQL verification requires a dedicated loopback database."); }
    if (!["postgres:", "postgresql:"].includes(db.protocol) || db.pathname !== "/shop_public_demo" ||
        !db.username || !db.password || db.hash || !loopback(db.hostname) ||
        [...db.searchParams.keys()].some(k => !["schema", "sslmode", "channel_binding"].includes(k) ||
          db.searchParams.getAll(k).length > 1) || (db.searchParams.get("schema") ?? "public") !== "public")
      throw new Error("PostgreSQL verification requires a dedicated loopback database.");
  }
  if (origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash ||
      (local ? !(origin.protocol === "http:" && loopback(origin.hostname)) : origin.protocol !== "https:"))
    throw new Error("Public demo requires a trusted application origin.");
  if (!env.AUTH_SECRET || !/^[a-f0-9]{64,128}$/i.test(env.AUTH_SECRET))
    throw new Error("Public demo requires an independent random authentication secret.");
  return { origin: origin.origin, postgres, local };
}
const demoAssets = new Set(require("./public-demo-assets.json"));
function isPublicDemoAsset(path) {
  return path === "/favicon.ico" || path.startsWith("/demo/") && demoAssets.has(path.slice(6));
}
function publicDemoPathAllowed(path, method, action = false) {
  if (action) return false;
  if (method === "POST") return /^\/api\/public-demo\/(quote|checkout|brand|session|reset)$/.test(path);
  if (!["GET", "HEAD"].includes(method)) return false;
  if (isPublicDemoAsset(path)) return true;
  return /^(\/|\/wishlist|\/checkout|\/faq|\/contact|\/policies\/(shipping|returns|privacy|terms)|\/products\/[a-zA-Z0-9_-]+|\/demo\/(orders|merchant|brand)|\/api\/products(?:\/[a-zA-Z0-9_-]+)?|\/api\/(health|ready)|\/robots\.txt|\/favicon\.ico)$/.test(path);
}
module.exports = { publicDemoBuildPrefix, bundledPublicDemo, postgresDemoVerification, isPublicDemoAsset, publicDemoRequested, validatePublicDemo, publicDemoPathAllowed };
