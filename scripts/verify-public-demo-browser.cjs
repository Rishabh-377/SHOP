const { chromium } = require("@playwright/test");
const { mkdirSync } = require("node:fs");
const { join } = require("node:path");
const origin = process.env.SHOP_PUBLIC_DEMO_TEST_ORIGIN;
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin ?? "")) throw new Error("Use a loopback demo origin.");
const evidence = process.env.SHOP_PUBLIC_DEMO_EVIDENCE;
if (evidence) mkdirSync(evidence, { recursive: true });
async function main() {
  const browser = await chromium.launch({ executablePath: process.env.SHOP_E2E_CHROME || undefined, headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    const other = await browser.newContext();
    const external = [];
    for (const session of [context, other]) await session.route("**/*", route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      external.push(new URL(route.request().url()).origin);
      return route.abort();
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const check = (condition, message) => { if (!condition) throw new Error(message); };
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    check((await page.locator("body").innerText()).includes("Payments disabled"), "Missing disclosure.");
    if (evidence) await page.screenshot({ path: join(evidence, "desktop-storefront.png") });
    for (const [slug, state, postalCode, subtotal, shipping, tax, total] of [
      ["moss-fleece-hoodie", "27", "400001", 136000, 7000, 7150, 150150],
      ["moss-fleece-hoodie", "29", "560001", 136000, 10000, 7300, 153300],
      ["cotton-lounge-shorts", "27", "400001", 84000, 7000, 10920, 101920],
    ]) {
      const result = await context.request.post(origin + "/api/public-demo/quote", {
        headers: { origin },
        data: { items: [{ productId: "demo8d1-demo-" + slug, quantity: 1 }], destination: { country: "IN", state, postalCode } },
      });
      check(result.ok(), "Expected pricing fixture quote failed: " + result.status());
      const quote = await result.json();
      check(quote.currency === "inr" && quote.subtotal === subtotal && quote.shipping === shipping &&
        quote.tax === tax && quote.total === total, "Synthetic INR pricing parity failed.");
      check((state === "27" ? quote.domestic.components.cgst + quote.domestic.components.sgst :
        quote.domestic.components.igst) === tax, "GST component parity failed.");
    }
    await page.goto(origin + "/?q=Hoodie");
    await page.getByRole("link", { name: "Moss Fleece Hoodie", exact: true }).waitFor();
    await page.goto(origin + "/?category=apparel");
    await page.getByRole("link", { name: "Moss Fleece Hoodie", exact: true }).waitFor();
    check(await page.getByRole("link", { name: "Ivory Wireless Headphones", exact: true }).count() === 0, "Category filter leaked another category.");
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Add to wishlist" }).first().click();
    await page.goto(origin + "/wishlist");
    check(await page.getByRole("button", { name: /remove/i }).first().isVisible(), "Wishlist did not persist.");
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    await page.locator('a[href^="/products/"]').first().click();
    await page.getByRole("button", { name: "Add to Cart" }).click();
    await page.goto(origin + "/checkout", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Place simulated order" }).waitFor({ state: "visible" });
    await page.waitForFunction(() => ![...document.querySelectorAll("button")].find(b => b.textContent.includes("Place simulated order"))?.disabled);
    if (evidence) await page.screenshot({ path: join(evidence, "simulated-checkout.png") });
    await page.getByRole("region", { name: "Illustrative GST breakdown" }).waitFor();
    await page.getByRole("button", { name: "Place simulated order" }).click();
    await page.getByText("Demo order confirmed").waitFor();
    await page.getByRole("link", { name: "Track demo orders" }).click();
    await page.getByText(/Confirmed → Preparing/).waitFor();
    const outsider = await other.newPage();
    const outsiderResponse = await outsider.goto(origin + "/demo/orders", { waitUntil: "domcontentloaded" });
    check(outsiderResponse?.ok(), "Outsider page status: " + outsiderResponse?.status());
    try { await outsider.getByText("No simulated orders yet.").waitFor({ timeout: 10000 }); }
    catch { throw new Error("Outsider session did not load: " + (await outsider.locator("body").innerText()).slice(0, 500)); }
    await page.goto(origin + "/demo/merchant");
    await page.getByRole("heading", { name: "Merchant showcase" }).waitFor();
    if (evidence) await page.screenshot({ path: join(evidence, "merchant-showcase.png") });
    await page.goto(origin + "/demo/brand");
    await page.getByLabel("Store name").fill("Visitor Studio");
    await page.getByLabel("Palette").selectOption("sage");
    await page.getByRole("button", { name: "Preview in my browser" }).click();
    await page.waitForURL(origin + "/");
    await page.getByRole("link", { name: "Visitor Studio home" }).waitFor();
    await outsider.goto(origin);
    check(!(await outsider.locator("body").innerText()).includes("Visitor Studio"), "Brand leaked to another visitor.");
    for (const path of ["/admin", "/account", "/api/checkout", "/api/webhooks/stripe", "/api/internal/commerce-maintenance"]) {
      const res = await context.request.post(origin + path, { data: {} });
      check(res.status() === 404, "Unexpected operational route: " + path);
    }
    const csrf = await context.request.post(origin + "/api/public-demo/brand", {
      headers: { origin: "https://untrusted.example" }, data: { name: "Bad", tagline: "Bad", palette: "original" },
    });
    check(csrf.status() === 403, "Cross-origin mutation was accepted.");
    const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
    const mobilePage = await mobile.newPage();
    await mobilePage.goto(origin, { waitUntil: "domcontentloaded" });
    if (evidence) await mobilePage.screenshot({ path: join(evidence, "mobile-storefront.png") });
    check(external.length === 0, "Browser attempted an external network request.");
    check(errors.length === 0, "Browser errors: " + errors.join(" | "));
    console.log("Public demo browser verification passed: browsing, wishlist, cart, checkout, tracking, isolation, branding, route denial, CSRF and mobile.");
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
