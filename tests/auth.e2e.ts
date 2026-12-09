import { expect, test } from "@playwright/test";

test.beforeEach(async ({ context, baseURL }) => {
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.origin === baseURL && url.pathname !== "/_next/image"
      ? route.continue()
      : route.abort();
  });
});

test("administrator signs in, manages a product, and signs out", async ({ page, context }) => {
  await page.goto("/admin/products");
  await expect(page).toHaveURL(/\/admin\/login/);
  await page.getByLabel("Administrator Email").fill(process.env.SHOP_E2E_ADMIN_EMAIL!);
  await page.getByLabel("Password").fill(process.env.SHOP_E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in to Dashboard" }).click();
  await expect(page).toHaveURL(/\/admin\/products$/);
  const flags = (await context.cookies()).map(({ name, secure, httpOnly, sameSite }) => ({
    name, secure, httpOnly, sameSite,
  }));
  expect(flags).toContainEqual({
    name: "shop_admin_session_v2", secure: true, httpOnly: true, sameSite: "Lax",
  });

  const archive = page.getByRole("button", { name: "Archive Fixture Archive Item" });
  await archive.click();
  await expect(page.getByRole("button", { name: "Restore Fixture Archive Item" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Restore Fixture Archive Item" })).toBeVisible();

  await page.goto("/admin/orders");
  await expect(page).toHaveURL(/\/admin\/orders$/);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin$/);
  await page.getByRole("button", { name: "Sign Out" }).click();
  await expect(page).toHaveURL(/\/admin\/login$/);
  expect((await context.cookies()).some((cookie) => cookie.name === "shop_admin_session_v2")).toBe(false);
  await page.goto("/admin/orders");
  await expect(page).toHaveURL(/\/admin\/login/);
});

test("customer registration, login, account, logout and cart persist", async ({ page, context }) => {
  const email = "shop-customer@example.test";
  const password = "fixture-customer-browser-password";
  await page.goto("/register");
  await page.locator('[name="name"]').fill("Fixture Customer");
  await page.locator('[name="email"]').fill(email);
  await page.locator('[name="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.getByRole("status").getByText(/check your inbox/i).waitFor();
  await page.goto("/login");
  await page.locator('[name="email"]').fill(email);
  await page.locator('[name="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/account$/);

  await page.goto("/account/orders");
  await expect(page).toHaveURL(/\/account\/orders$/);
  await page.goto("/account");
  await page.getByRole("button", { name: "Sign Out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/account");
  await expect(page).toHaveURL(/\/login/);

  await page.locator('[name="email"]').fill(email);
  await page.locator('[name="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/account$/);

  const foreignOrder = await page.goto("/orders/private-owner-order");
  expect(foreignOrder?.status()).toBe(404);
  await expect(page.getByText("Private Fixture Address")).toHaveCount(0);
  await page.goto("/account/orders");
  await expect(page.getByText(/OWNER-ONLY/)).toHaveCount(0);

  await page.goto("/admin/login");
  await page.getByLabel("Administrator Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in to Dashboard" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Invalid email or administrative password." })).toBeVisible();
  expect((await context.cookies()).some((cookie) => cookie.name === "shop_admin_session_v2")).toBe(false);

  await page.goto("/products/fixture-cart");
  await page.getByRole("button", { name: "Add to Cart", exact: true }).click();
  await expect(page.getByRole("button", { name: /shopping cart with 1 items/i })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: /shopping cart with 1 items/i })).toBeVisible();
});

test.describe("native customer form submission", () => {
  test.use({ javaScriptEnabled: false });

  test("registration and logout work without JavaScript", async ({ page }) => {
    await page.goto("/register");
    await page.locator('[name="name"]').fill("Fixture Native Customer");
    await page.locator('[name="email"]').fill("native-customer@example.test");
    await page.locator('[name="password"]').fill("fixture-native-customer-password");
    await page.locator('button[type="submit"]').click();
    await page.getByRole("status").getByText(/check your inbox/i).waitFor();
    await page.goto("/login");
    await page.locator('[name="email"]').fill("native-customer@example.test");
    await page.locator('[name="password"]').fill("fixture-native-customer-password");
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/account$/);
    await page.getByRole("button", { name: "Sign Out" }).click();
    await expect(page).toHaveURL(/\/login$/);
  });
});

test("only the owning customer can read order details and logout revokes a copied session", async ({ page, context }) => {
  const path = "/orders/private-owner-order";
  const denied = await page.goto(path);
  expect(denied?.status()).toBe(404);
  expect(denied?.headers()["cache-control"]).toContain("no-store");

  await page.goto("/login");
  await page.locator('[name="email"]').fill("order-owner@example.test");
  await page.locator('[name="password"]').fill("fixture-owner-browser-password");
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/account$/);
  await page.goto("/account/orders");
  await expect(page.locator('a[href="/orders/unclaimed-legacy-order"]')).toHaveCount(0);
  const allowed = await page.goto(path);
  expect(allowed?.status()).toBe(200);
  await expect(page.getByText("Order #OWNER-ONLY")).toBeVisible();
  await expect(page.getByText("Private Fixture Address")).toHaveCount(0);
  const session = (await context.cookies()).find((cookie) => cookie.name === "shop_customer_jwt");
  if (!session) throw new Error("Fixture customer session missing");

  await page.goto("/account");
  await page.getByRole("button", { name: "Sign Out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await context.addCookies([session]);
  expect((await page.goto(path))?.status()).toBe(404);
});

test("shows the server coupon total before payment and keeps the cart on an unverified return", async ({ page }) => {
  await page.goto("/products/fixture-cart");
  await page.getByRole("button", { name: "Add to Cart", exact: true }).click();
  await page.getByRole("button", { name: "Close shopping cart" }).click();
  await page.goto("/checkout");
  await expect(page.getByRole("button", { name: "Continue to payment" })).toBeEnabled();
  await page.getByRole("textbox", { name: "Coupon code", exact: true }).fill("BROWSER5");
  await page.getByRole("form", { name: "Checkout coupon" }).getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("−$5.00", { exact: true })).toBeVisible();
  await expect(page.getByText("$7.00", { exact: true })).toBeVisible();
  await page.goto("/checkout/success?payment_intent=pi_unverified&redirect_status=succeeded");
  await expect(page.getByRole("heading", { name: "Payment status unavailable" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Payment confirmed" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /shopping cart with 1 items/i })).toBeVisible();
});

test("shows held stock as unavailable publicly and permits a staff stock adjustment", async ({ page }) => {
  await page.goto("/products/fixture-reserved");
  await expect(page.getByRole("button", { name: "Sold Out" })).toBeDisabled();
  const catalog = await page.request.get("/api/products/fixture-reserved");
  expect(await catalog.json()).not.toHaveProperty("reservedCount");

  await page.goto("/admin/products");
  await page.getByLabel("Administrator Email").fill(process.env.SHOP_E2E_ADMIN_EMAIL!);
  await page.getByLabel("Password").fill(process.env.SHOP_E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in to Dashboard" }).click();
  await expect(page).toHaveURL(/\/admin\/products$/);
  const row = page.getByRole("row").filter({ hasText: "Fixture Reserved Item" });
  await expect(row.getByText("1 on hand · 1 reserved")).toBeVisible();
  await row.getByRole("spinbutton").fill("2");
  await row.getByRole("button", { name: "Update stock" }).click();
  await expect(row.getByText("2 on hand · 1 reserved")).toBeVisible();
  await page.goto("/products/fixture-reserved");
  await expect(page.getByRole("button", { name: "Add to Cart", exact: true })).toBeEnabled();
});

test("catalog search filters the storefront and the public search endpoint", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Search products" }).fill("reserved");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByRole("link", { name: "View details for Fixture Reserved Item" })).toBeVisible();
  await expect(page.getByRole("link", { name: "View details for Fixture Cart Item" })).toHaveCount(0);
  const response = await page.request.get("/api/products?search=reserved");
  expect(response.ok()).toBe(true);
  expect(await response.json()).toMatchObject([{ slug: "fixture-reserved" }]);
});

test("admin can edit a listing and its storefront price without resetting stock", async ({ page }) => {
  await page.goto("/admin/products");
  await page.getByLabel("Administrator Email").fill(process.env.SHOP_E2E_ADMIN_EMAIL!);
  await page.getByLabel("Password").fill(process.env.SHOP_E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in to Dashboard" }).click();
  await page.getByRole("link", { name: "Edit Fixture Cart Item" }).click();
  await page.getByLabel("Title", { exact: true }).fill("Updated Cart Fixture");
  await page.getByLabel("Price (USD)", { exact: true }).fill("15.00");
  await page.getByLabel("Image", { exact: true }).fill("/demo/image-unavailable.webp");
  await page.getByRole("button", { name: "Save listing" }).click();
  await expect(page.getByRole("status").getByText("Listing saved.")).toBeVisible();
  await page.goto("/products/fixture-cart");
  await expect(page.getByRole("heading", { name: "Updated Cart Fixture" })).toBeVisible();
  await expect(page.getByText("$15.00", { exact: true })).toBeVisible();
  await expect(page.getByText("Only 3 units remaining", { exact: true })).toBeVisible();
});
