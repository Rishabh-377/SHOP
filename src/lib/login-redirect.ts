const redirectOrigin = "https://shop.invalid";
const adminDestinations = new Set([
  "/admin", "/admin/products", "/admin/orders", "/admin/customers", "/admin/coupons", "/admin/categories", "/admin/refunds", "/admin/returns", "/admin/reconciliation", "/admin/staff", "/admin/staff/security", "/admin/analytics", "/admin/products/import", "/admin/inventory", "/admin/activity", "/admin/settings", "/admin/settings/branding", "/admin/settings/branding/preview-shell",
]);

export function getLoginRedirect(value: unknown, area: "admin" | "customer") {
  const fallback = area === "admin" ? "/admin" : "/account";
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || /[\\\x00-\x20\x7f]/.test(value)) {
    return fallback;
  }

  const target = new URL(value, redirectOrigin);
  if (target.origin !== redirectOrigin || target.pathname.startsWith("//")) return fallback;
  if (area === "admin" && !adminDestinations.has(target.pathname) && !/^\/admin\/(?:products|customers)\/[A-Za-z0-9_-]+$/.test(target.pathname)) return fallback;
  return target.pathname + target.search + target.hash;
}
