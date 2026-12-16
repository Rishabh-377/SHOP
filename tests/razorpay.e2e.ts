import { createHmac } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

async function checkout(page: Page) {
  await page.goto("/products/india-demo-moss-fleece-hoodie");
  await page.getByRole("button", { name: "Add to Cart", exact: true }).click();
  await page.getByRole("button", { name: "Close shopping cart" }).click();
  await page.goto("/checkout");
  const delivery = page.getByRole("form", { name: "Indian delivery quote" });
  await delivery.getByLabel("State or union territory").selectOption("27");
  await delivery.getByLabel("PIN code").fill("400001");
  await delivery.getByRole("button", { name: "Check delivery" }).click();
  await expect(page.getByText("GST added", { exact: true })).toBeVisible();
  const form = page.getByRole("form", { name: "Razorpay test checkout" });
  for (const [label, value] of Object.entries({
    "Recipient name": "Synthetic Browser Customer", "Email address": "synthetic-browser@example.test", "Indian mobile number": "98765 43210",
    "City": "Mumbai", "Street address": "12 Fixture Street", "Locality": "Synthetic area",
  })) await form.getByLabel(label, { exact: true }).fill(value);
  return form.getByRole("button", { name: "Continue to Razorpay" });
}

test.beforeEach(async ({ context, baseURL }) => {
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin === baseURL) return route.continue();
    if (url.href === "https://checkout.razorpay.com/v1/checkout.js") {
      return route.fulfill({ contentType: "application/javascript", body: `
        window.Razorpay = class {
          constructor(options) { this.options = options; }
          on(name, callback) { if (name === "payment.failed") this.failed = callback; }
          open() {
            const modal = document.createElement("section");
            modal.setAttribute("aria-label", "Synthetic Razorpay modal");
            modal.setAttribute("role", "dialog");
            const button = (label, click) => {
              const element = document.createElement("button");
              element.textContent = label;
              element.addEventListener("click", click);
              modal.appendChild(element);
            };
            button("Decline synthetic payment", () => this.failed());
            button("Dismiss synthetic payment", () => { modal.remove(); this.options.modal.ondismiss(); });
            button("Capture synthetic payment", async () => {
              const payment = "pay_" + this.options.order_id.slice(6);
              const enc = new TextEncoder();
              const key = await crypto.subtle.importKey("raw", enc.encode(${JSON.stringify(process.env.SHOP_RAZORPAY_E2E_KEY)}),
                { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
              const tag = await crypto.subtle.sign("HMAC", key, enc.encode(this.options.order_id + "|" + payment));
              this.options.handler({ razorpay_order_id: this.options.order_id, razorpay_payment_id: payment,
                razorpay_signature: Array.from(new Uint8Array(tag), b => b.toString(16).padStart(2, "0")).join("") });
              modal.remove();
            });
            document.body.appendChild(modal);
          }
        };
      ` });
    }
    return route.abort();
  });
});

test("launches sandbox checkout, handles failure and dismissal, and shows private pending status", async ({ page, browser, baseURL }) => {
  const submit = await checkout(page);
  const request = page.waitForResponse(response => response.url().endsWith("/api/checkout/razorpay"));
  await submit.click();
  const { reference } = await (await request).json();
  await page.getByRole("button", { name: "Decline synthetic payment" }).click();
  await expect(page.getByText("The payment attempt failed.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Dismiss synthetic payment" }).click();
  await expect(page.getByText("Checkout closed.", { exact: false })).toBeVisible();
  await page.getByRole("link", { name: "Check Razorpay payment status" }).click();
  await expect(page.getByRole("heading", { name: "Payment pending" })).toBeVisible();
  const stranger = await browser.newContext({ baseURL });
  try { expect((await stranger.request.get(`/orders/${reference}/status`)).status()).toBe(404); }
  finally { await stranger.close(); }
});

test("confirms a signed fixture only after authenticated provider reads and opens the guest order", async ({ page }) => {
  await (await checkout(page)).click();
  await page.getByRole("button", { name: "Capture synthetic payment" }).click();
  await expect(page.getByRole("heading", { name: "Payment confirmed" })).toBeVisible();
  await page.getByRole("link", { name: "View order status" }).click();
  await expect(page.getByRole("heading", { name: /Order #rz_/ })).toBeVisible();
  const policy = await page.request.get("/checkout");
  expect(policy.headers()["content-security-policy"]).toContain("https://checkout.razorpay.com");
  expect((await page.request.get("/")).headers()["content-security-policy"]).not.toContain("razorpay.com");
});
