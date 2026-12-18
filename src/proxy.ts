import { NextRequest, NextResponse } from "next/server";
import { publicDemoRequested, publicDemoPathAllowed, isPublicDemoAsset, validatePublicDemo } from "../scripts/public-demo-config.cjs";
import { createDemoLimiter } from "./lib/public-demo/security";
import { verifyPublicDemoDatabase } from "../scripts/public-demo-database.cjs";
const demoReadLimit = createDemoLimiter(1000, 120);
export async function proxy(request: NextRequest) {
  const isDev = process.env.NODE_ENV === "development";
  const path = request.nextUrl.pathname;
  // Preserve Next's framework-asset response headers outside the public demo.
  if (path === "/_next/image" && !publicDemoRequested()) return NextResponse.next();
  if (publicDemoRequested()) {
    const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow",
      "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY" };
    try {
      const { postgres } = validatePublicDemo();
      if (!publicDemoPathAllowed(path, request.method, request.headers.has("next-action")))
        return new NextResponse("Not found", { status: 404, headers });
      if (request.method === "POST") {
        const length = request.headers.get("content-length");
        if (length && (!/^\d+$/.test(length) || Number(length) > 16384))
          return new NextResponse("Request too large", { status: 413, headers });
      }
      if (request.nextUrl.search.length > 2048) return new NextResponse("Request too large", { status: 414, headers });
      if (!isPublicDemoAsset(path) && path !== "/api/health") {
        const client = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "anonymous";
        if (!demoReadLimit(client)) return new NextResponse("Please try again later", { status: 429, headers: { ...headers, "Retry-After": "60" } });
        if (postgres && path !== "/api/ready") await verifyPublicDemoDatabase();
      }
    } catch {
      return new NextResponse("Demo temporarily unavailable", { status: 503, headers });
    }
  }
  const brandPreview = path === "/admin/settings/branding/preview";
  const requestHeaders = new Headers(request.headers);
  requestHeaders.delete("x-shop-preview-document");
  if (brandPreview) requestHeaders.set("x-shop-preview-document", "1");
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  if (["/account", "/orders", "/admin", "/checkout/success", "/verify-email", "/reset-password", "/forgot-password", "/wishlist"].some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  )) {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    response.headers.set("Referrer-Policy", "strict-origin");
  } else {
    response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  }

  const adminDocument = path === "/admin" || path.startsWith("/admin/");

  // Existing security headers
  response.headers.set("X-Frame-Options", brandPreview ? "SAMEORIGIN" : "DENY");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), browsing-topics=()"
  );
  response.headers.set("X-DNS-Prefetch-Control", "on");

  // HSTS — enforce HTTPS in production
  if (!isDev) {
    response.headers.set(
      "Strict-Transport-Security",
      "max-age=63072000; includeSubDomains; preload"
    );
  }

  // Content-Security-Policy
  const scriptSrc = isDev
    ? "'self' 'unsafe-inline' 'unsafe-eval' https://js.stripe.com"
    : "'self' 'unsafe-inline' https://js.stripe.com";

  const razorpayCheckout = path === "/checkout" && process.env.SHOP_ENV === "razorpay-sandbox" &&
    process.env.SHOP_ENABLE_RAZORPAY_TEST_PAYMENTS === "1" && !process.env.VERCEL_ENV;
  const razorpayHost = razorpayCheckout ? " https://checkout.razorpay.com" : "";
  const razorpayApi = razorpayCheckout ? " https://api.razorpay.com" : "";
  const csp = [
    `default-src 'self'`,
    `script-src ${scriptSrc}${razorpayHost}`,
    `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`,
    `img-src 'self' data: blob: https: http:`,
    `font-src 'self' https://fonts.gstatic.com`,
    `connect-src 'self' https://api.stripe.com https://m.stripe.com https://m.stripe.network${razorpayApi}${razorpayHost}`,
    `frame-src ${adminDocument ? "'self' " : ""}https://js.stripe.com https://hooks.stripe.com${razorpayHost}${razorpayApi}`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors ${brandPreview ? "'self'" : "'none'"}`,
  ].join("; ");

  response.headers.set("Content-Security-Policy", publicDemoRequested() ? [
    "default-src 'self'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:", "font-src 'self'", "connect-src 'self'", "frame-src 'none'",
    "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
  ].join("; ") : csp);
  if (publicDemoRequested()) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    response.headers.set("Cache-Control", "private, no-store");
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|favicon.ico).*)",
  ],
};
