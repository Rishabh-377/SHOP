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
    await expect(page).toHaveURL(/\/account$/);
    await page.getByRole("button", { name: "Sign Out" }).click();
    await expect(page).toHaveURL(/\/login$/);
  });
});
