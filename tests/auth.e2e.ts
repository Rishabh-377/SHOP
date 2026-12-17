import { readFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { Secret, TOTP } from "otpauth";
import sharp from "sharp";
import { expect, test, type Locator, type Page } from "@playwright/test";

type FixtureRole = "OWNER" | "OWNER_SECOND" | "FINANCE" | "MANAGER" | "ACTIVATE";
type StaffFixture = { email: string; password: string; seed?: string; activation?: string };
const previousSteps = new Map<string, number>();

function staffFixture(role: FixtureRole): StaffFixture {
  const roster = JSON.parse(process.env.SHOP_E2E_STAFF ?? "{}") as Record<string, StaffFixture>;
  const staff = roster[`${test.info().title}:${role}`];
  if (!staff) throw new Error("Staff browser fixture unavailable");
  return staff;
}

function codeFor(seed: string, step = Math.floor(Date.now() / 30_000)) {
  return new TOTP({ secret: Secret.fromBase32(seed) }).generate({ timestamp: step * 30_000 });
}

async function enterStaffPassword(page: Page, staff: Pick<StaffFixture, "email" | "password">) {
  await page.getByLabel("Administrator Email").fill(staff.email);
  await page.getByLabel("Password").fill(staff.password);
  await page.getByRole("button", { name: "Sign in to Dashboard" }).click();
  await expect(page).toHaveURL(/\/admin\/login\/verify$/);
}

async function signInStaff(page: Page, role: FixtureRole) {
  const staff = staffFixture(role);
  await enterStaffPassword(page, staff);
  await expect(page.getByLabel("Authenticator code")).toBeVisible();
  // Use the preceding valid step so the current one remains available for step-up.
  const remaining = 30_000 - Date.now() % 30_000;
  if (remaining < 3_000) await new Promise(resolve => setTimeout(resolve, remaining + 100));
  const step = Math.floor(Date.now() / 30_000) - 1;
  await page.getByLabel("Authenticator code").fill(codeFor(staff.seed!, step));
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  previousSteps.set(staff.email, step);
}

async function freshCredentials(form: Page | Locator, staff: StaffFixture, reserve = true) {
  let step = Math.floor(Date.now() / 30_000);
  while (step <= (previousSteps.get(staff.email) ?? -1)) {
    await new Promise(resolve => setTimeout(resolve, 300));
    step = Math.floor(Date.now() / 30_000);
  }
  await form.getByLabel("Your current password").fill(staff.password);
  await form.getByLabel("Authenticator code").fill(codeFor(staff.seed!, step));
  if (reserve) previousSteps.set(staff.email, step);
}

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
  await signInStaff(page, "OWNER");
  await expect(page).toHaveURL(/\/admin\/products$/);
  const flags = (await context.cookies()).map(({ name, secure, httpOnly, sameSite }) => ({
    name, secure, httpOnly, sameSite,
  }));
  expect(flags).toContainEqual({
    name: "shop_staff_session", secure: true, httpOnly: true, sameSite: "Lax",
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
  expect((await context.cookies()).some((cookie) => cookie.name === "shop_staff_session")).toBe(false);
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
  expect((await context.cookies()).some((cookie) => cookie.name === "shop_staff_session")).toBe(false);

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
  await signInStaff(page, "OWNER");
  await expect(page).toHaveURL(/\/admin\/products$/);
  const row = page.getByRole("row").filter({ hasText: "Fixture Reserved Item" });
  await expect(row.getByText("1 on hand · 1 reserved")).toBeVisible();
  await row.getByRole("spinbutton", { name: "On hand for Fixture Reserved Item" }).fill("2");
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
  await signInStaff(page, "OWNER");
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

test("customer return and merchant disposition preserve private order access", async ({ page, context, browser, baseURL }) => {
  await page.goto("/login");
  await page.locator('[name=email]').fill("order-owner@example.test");
  await page.locator('[name=password]').fill("fixture-owner-browser-password");
  await page.locator('button[type=submit]').click();
  await expect(page).toHaveURL(/\/account$/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/orders/fixture-return-order");
  await page.getByText("Request a return", { exact: true }).click();
  await page.getByRole("button", { name: "Submit return request" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "ineligible" })).toBeVisible();
  await page.getByRole("spinbutton").fill("1");
  await page.getByRole("button", { name: "Submit return request" }).click();
  await expect(page.getByText("Return request received for merchant review.")).toBeVisible();
  await page.goto("/admin/returns");
  await expect(page).toHaveURL(/\/admin\/login/);

  const outsider = await browser.newContext({ baseURL });
  try {
    const outsidePage = await outsider.newPage();
    expect((await outsidePage.goto("/orders/fixture-return-order"))?.status()).toBe(404);
  } finally { await outsider.close(); }

  await signInStaff(page, "OWNER");
  await expect(page).toHaveURL(/\/admin\/returns$/);
  const row = page.locator("article").filter({ hasText: "RETURN-BROWSER" });
  for (const status of ["approved", "awaiting return", "received"]) {
    const details = row.locator("details").filter({ has: page.getByText("Record a decision", { exact: true }) });
    if (await details.getAttribute("open") === null) await details.locator("summary").click();
    await details.locator('input[name=reason]').fill("Fixture merchant decision");
    await details.getByRole("button", { name: "Save decision" }).click();
    await expect(row.getByRole("heading")).toContainText(status);
  }
  await row.getByText("Inspect item", { exact: true }).click();
  await row.getByLabel("Received units").fill("1");
  await row.getByLabel("Disposition").selectOption("RESELLABLE");
  await row.getByLabel("Staff inspection reason").fill("Unopened fixture");
  await row.getByRole("button", { name: "Save inspection" }).click();
  await expect(row.getByText(/1 received/)).toBeVisible();
  const decision = row.locator("details").filter({ has: page.getByText("Record a decision", { exact: true }) });
  if (await decision.getAttribute("open") === null) await decision.locator("summary").click();
  await decision.locator('input[name=reason]').fill("Inspection complete");
  await decision.getByRole("button", { name: "Save decision" }).click();
  await expect(row.getByRole("heading")).toContainText("inspected");
  await row.getByText("Approve stock restoration", { exact: true }).click();
  await row.getByLabel("Reason", { exact: true }).fill("Resellable fixture");
  await row.getByLabel("Restore 1 available units").check();
  await row.getByRole("button", { name: "Restore received units" }).click();
  await expect(row.getByText("1 units restored")).toBeVisible();
  expect((await context.cookies()).some(cookie => cookie.name === "shop_staff_session")).toBe(true);
});

test("merchant dispatch and case acknowledgment expose only customer-safe history", async ({ page }) => {
  await page.goto("/admin/orders?q=SHIP-BROWSER");
  await signInStaff(page, "OWNER");
  await expect(page).toHaveURL(/\/admin\/orders$/);
  await page.goto("/admin/orders?q=SHIP-BROWSER");
  const row = page.getByRole("row").filter({ hasText: "SHIP-BROWSER" });
  for (const [value, status] of [["PROCESSING", "processing"], ["READY_TO_SHIP", "ready to ship"], ["SHIPPED", "shipped"]]) {
    const editor = row.locator("details").filter({ has: page.getByText("Change fulfillment", { exact: true }) });
    if (await editor.getAttribute("open") === null) await editor.locator("summary").click();
    await editor.getByLabel("Next status").selectOption(value);
    await editor.getByLabel("Private staff note").fill("Private browser fixture note");
    if (value === "SHIPPED") {
      await editor.getByLabel("Carrier").selectOption("UPS");
      await editor.getByLabel("Tracking reference").fill("TEST-BROWSER-TRACK");
    }
    await editor.getByLabel("Confirm change").check();
    await editor.getByRole("button", { name: "Save fulfillment" }).click();
    await expect(row.getByText(status, { exact: true })).toBeVisible();
  }
  await page.goto("/admin/reconciliation");
  const review = page.locator("article").filter({ hasText: "pi_browser_case" });
  await review.getByText("Review case", { exact: true }).click();
  await review.getByLabel("Private review note").fill("Acknowledged browser fixture");
  await freshCredentials(review, staffFixture("OWNER"));
  await review.getByRole("button", { name: "Save case decision" }).click();
  await expect(review.getByRole("heading")).toContainText("acknowledged");
  await page.goto("/admin/refunds");
  await expect(page.getByRole("columnheader", { name: "Net captured" })).toBeVisible();

  await page.goto("/login");
  await page.locator('[name=email]').fill("order-owner@example.test");
  await page.locator('[name=password]').fill("fixture-owner-browser-password");
  await page.locator('button[type=submit]').click();
  await expect(page).toHaveURL(/\/account$/);
  await page.goto("/orders/fixture-ship-order");
  await expect(page.getByRole("heading", { name: "Recorded shipment history" })).toBeVisible();
  await expect(page.getByText(/UPS · TEST-BROWSER-TRACK/)).toBeVisible();
  await expect(page.getByText("Private browser fixture note")).toHaveCount(0);
});

test("owner provisions a restricted staff account and revokes its browser", async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const email = `staff-${randomBytes(5).toString("hex")}@example.test`;
  const temporary = randomBytes(20).toString("hex");
  const replacement = randomBytes(20).toString("hex");
  await page.goto("/admin/staff");
  await signInStaff(page, "OWNER");
  await expect(page).toHaveURL(/\/admin\/staff$/);
  const create = page.locator("details").filter({ has: page.locator("summary").getByText("Create staff account", { exact: true }) });
  await create.locator("summary").click();
  await create.getByLabel("Staff name").fill("Browser Analyst");
  await create.getByLabel("Staff email").fill(email);
  await create.getByLabel("Temporary password").fill(temporary);
  await freshCredentials(create, staffFixture("OWNER"));
  await create.getByRole("button", { name: "Create staff account" }).click();
  const status = create.getByRole("status");
  await expect(status).toContainText("Staff change recorded.");
  const activation = (await status.innerText()).trim().split(/\s+/).at(-1)!;

  const restricted = await browser.newContext({ baseURL });
  try {
    const portal = await restricted.newPage();
    await portal.goto("/admin/login");
    await enterStaffPassword(portal, { email, password: temporary });
    await expect(portal.getByRole("heading", { name: "Replace your temporary password" })).toBeVisible();
    await portal.getByLabel("Activation code").fill(activation);
    await portal.getByLabel("New password").fill(replacement);
    await portal.getByRole("button", { name: "Continue", exact: true }).click();
    const seed = await portal.getByTestId("mfa-setup-key").innerText();
    await portal.getByLabel("Authenticator code").fill(codeFor(seed));
    await portal.getByRole("button", { name: "Confirm authenticator" }).click();
    await expect(portal.getByRole("status")).toContainText("Save these recovery codes offline");
    await portal.getByRole("link", { name: "Continue to merchant dashboard" }).click();
    await expect(portal).toHaveURL(/\/admin$/);
    await expect(portal.getByRole("link", { name: "Customers", exact: true })).toHaveCount(0);
    const forbidden = await portal.goto("/admin/customers");
    expect(forbidden?.status()).toBe(404);
    const manage = page.locator("li").filter({ hasText: "Browser Analyst" });
    await manage.getByText("Manage Browser Analyst").click();
    await manage.getByLabel("Action").selectOption("DISABLE");
    await freshCredentials(manage, staffFixture("OWNER"));
    await manage.getByRole("button", { name: "Confirm staff change" }).click();
    await expect(manage.getByText("Disabled", { exact: true })).toBeVisible();
    await portal.goto("/admin");
    await expect(portal).toHaveURL(/\/admin\/login/);
  } finally { await restricted.close(); }
});

test("merchant analytics filters the captured ledger and exports date-filtered CSV", async ({ page }) => {
  await page.goto("/admin/analytics");
  await signInStaff(page, "OWNER");
  await expect(page).toHaveURL(/\/admin\/analytics$/);
  await expect(page.getByRole("heading", { name: "Captured sales and refunds · minor units" })).toBeVisible();
  await page.getByLabel("Period").selectOption("today");
  await page.getByRole("button", { name: "Apply range" }).click();
  await expect(page).toHaveURL(/period=today/);
  const [response, download] = await Promise.all([
    page.waitForResponse(r => r.url().includes("/api/admin/exports")),
    page.waitForEvent("download", { timeout: 8000 }),
    page.getByRole("link", { name: "Export Sales" }).click(),
  ]);
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect(await readFile((await download.path())!, "utf8")).toContain('"gross_minor"');
});

test("owner previews, imports and finds a listing by SKU and low-stock threshold", async ({ page }) => {
  await page.goto("/admin/products/import");
  await signInStaff(page, "OWNER");
  await expect(page).toHaveURL(/\/admin\/products\/import$/);
  await page.getByLabel("CSV file").setInputFiles({ name: "fixture.csv", mimeType: "text/csv", buffer: Buffer.from(
    "sku,slug,title,description,price_minor,available_stock,category_slug,image_path,active\r\n" +
    "STOCK-CSV,browser-import-stock,CSV stock fixture,Synthetic listing,1500,7,,/demo/kettle.webp,true\r\n",
  ) });
  await page.getByRole("button", { name: "Preview CSV" }).click();
  await expect(page.getByRole("heading", { name: "Review 1 records" })).toBeVisible();
  await page.getByRole("button", { name: "Confirm import" }).click();
  await expect(page.getByRole("status").filter({ hasText: "1 product records applied" })).toBeVisible();
  await page.goto("/admin/products?q=STOCK-CSV");
  const row = page.getByRole("row").filter({ hasText: "CSV stock fixture" });
  await row.getByLabel("Low-stock threshold for CSV stock fixture").fill("8");
  await row.getByRole("button", { name: "Save threshold" }).click();
  await expect(row.getByText("Low Stock (7)")).toBeVisible();
  await page.goto("/admin/products?q=STOCK-CSV&filter=low");
  await expect(page.getByText("CSV stock fixture", { exact: true })).toBeVisible();
  const [exported] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Export products" }).click(),
  ]);
  const csv = await readFile((await exported.path())!, "utf8");
  expect(csv).toContain('"available_stock"');
  expect(csv).toContain('"STOCK-CSV"');
  await page.goto("/admin/inventory");
  await expect(page.getByText("CSV product creation", { exact: true })).toBeVisible();
});

test("merchant customer directory captures order evidence and excludes guest matches", async ({ page }) => {
  await page.goto("/admin/customers");
  await signInStaff(page, "OWNER");
  await page.getByLabel("Name or email").fill("order-owner@example.test");
  await page.getByLabel("Segment").selectOption("returning");
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  const customer = page.getByRole("row").filter({ hasText: "order-owner@example.test" });
  await expect(customer).toContainText("3 total · 2 captured");
  await expect(customer).toContainText("USD 2400 / 0");
  await customer.getByRole("link").click();
  await expect(page.getByRole("heading", { name: "Recent orders" })).toBeVisible();
  await expect(page.getByText("UNCLAIMED-LEGACY")).toHaveCount(0);
  await expect(page.getByText("Private Fixture Address")).toHaveCount(0);
  await page.getByRole("link", { name: "SHIP-BROWSER" }).click();
  await expect(page.getByText("#SHIP-BROWSER")).toBeVisible();
});

test("owner changes public settings and reads redacted merchant activity on mobile", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/settings");
  await signInStaff(page, "OWNER");
  await expect(page.getByRole("navigation", { name: "Administration" })).toBeVisible();
  await page.getByLabel("Store name", { exact: true }).fill("Browser Fixture Shop");
  await page.getByLabel("Homepage headline").fill("Browser fixture headline");
  await page.getByLabel("Store announcement").fill("<script>unsafe fixture</script>");
  await freshCredentials(page, staffFixture("OWNER"), false);
  await page.getByRole("button", { name: "Save store settings" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Check the settings" })).toBeVisible();
  await page.getByLabel("Store announcement").fill("Synthetic browser fixture announcement");
  await page.getByLabel("Reporting timezone offset from UTC in minutes").fill("330");
  await freshCredentials(page, staffFixture("OWNER"));
  await page.getByRole("button", { name: "Save store settings" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Store settings saved." })).toBeVisible();
  await page.getByRole("link", { name: "Activity", exact: true }).click();
  await page.getByLabel("Category").selectOption("settings");
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await expect(page.getByRole("cell", { name: "store settings updated" })).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Browser fixture headline" })).toBeVisible();
  await expect(page.getByText("Synthetic browser fixture announcement")).toBeVisible();
  expect(await page.locator("body").evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(390);
  expect(errors).toEqual([]);
});

test("Proxy preserves private headers, redirects and framework asset exclusions", async ({ request }) => {
  const guestRedirect = await request.get("/admin/products", { maxRedirects: 0 });
  expect(guestRedirect.status()).toBe(307);
  expect(guestRedirect.headers().location).toContain("/admin/login?from=");
  const accountRedirect = await request.get("/account", { maxRedirects: 0 });
  expect(accountRedirect.status()).toBe(307);
  expect(accountRedirect.headers().location).toContain("/login");

  for (const response of [
    guestRedirect,
    accountRedirect,
    ...await Promise.all([
      "/account/orders", "/orders/private-owner-order", "/checkout/success",
      "/verify-email", "/reset-password", "/forgot-password", "/wishlist",
    ].map((route) => request.get(route, { maxRedirects: 0 }))),
  ]) {
    const headers = response.headers();
    expect(headers["cache-control"]).toMatch(/\bprivate\b/);
    expect(headers["cache-control"]).toMatch(/\bno-store\b/);
    expect(headers["x-robots-tag"]).toBe("noindex, nofollow");
    expect(headers["referrer-policy"]).toBe("strict-origin");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-dns-prefetch-control"]).toBe("on");
    expect(headers["permissions-policy"]).toBe("camera=(), microphone=(), geolocation=(), browsing-topics=()");
    expect(headers["strict-transport-security"]).toBe("max-age=63072000; includeSubDomains; preload");
    const policy = headers["content-security-policy"];
    expect(policy).toContain("script-src 'self' 'unsafe-inline' https://js.stripe.com;");
    const isAdmin = new URL(response.url()).pathname.startsWith("/admin/");
    expect(policy).toContain(`frame-src ${isAdmin ? "'self' " : ""}https://js.stripe.com https://hooks.stripe.com;`);
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).not.toContain("'unsafe-eval'");
  }

  const publicPage = await request.get("/");
  expect(publicPage.ok()).toBe(true);
  expect(publicPage.headers()["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(publicPage.headers()["x-robots-tag"]).toBeUndefined();
  const script = (await publicPage.text()).match(/<script[^>]+src="(\/_next\/static\/[^"]+\.js)"/)?.[1];
  if (!script) throw new Error("Production storefront script not found");
  for (const route of [script, "/_next/image?url=%2Fdemo%2Fhero.webp&w=640&q=75", "/favicon.ico"]) {
    const asset = await request.get(route);
    expect(asset.status()).toBe(route === "/favicon.ico" ? 404 : 200);
    expect(asset.headers()["content-security-policy"] ?? "").not.toContain("js.stripe.com");
    expect(asset.headers()["referrer-policy"]).toBeUndefined();
    expect(asset.headers()["x-robots-tag"]).toBeUndefined();
  }
});

test("two simultaneous customer sessions see only their own private order data", async ({ browser, baseURL }) => {
  const owner = await browser.newContext({ baseURL });
  const stranger = await browser.newContext({ baseURL });
  try {
    await Promise.all([owner, stranger].map((session) => session.route("**/*", (route) => {
      const url = new URL(route.request().url());
      return url.origin === baseURL && url.pathname !== "/_next/image" ? route.continue() : route.abort();
    })));
    const ownerPage = await owner.newPage();
    const strangerPage = await stranger.newPage();
    const strangerEmail = "other-order-reader@example.test";
    const strangerPassword = "fixture-other-reader-password";
    await strangerPage.goto("/register");
    await strangerPage.locator('[name="name"]').fill("Other Fixture Reader");
    await strangerPage.locator('[name="email"]').fill(strangerEmail);
    await strangerPage.locator('[name="password"]').fill(strangerPassword);
    await strangerPage.locator('button[type="submit"]').click();
    await expect(strangerPage.getByRole("status").getByText(/check your inbox/i)).toBeVisible();

    for (const [page, email, password] of [
      [ownerPage, "order-owner@example.test", "fixture-owner-browser-password"],
      [strangerPage, strangerEmail, strangerPassword],
    ] as const) {
      await page.goto("/login");
      await page.locator('[name="email"]').fill(email);
      await page.locator('[name="password"]').fill(password);
      await page.locator('button[type="submit"]').click();
      await expect(page).toHaveURL(/\/account$/);
    }

    const route = "/orders/private-owner-order";
    for (let visit = 0; visit < 2; visit++) {
      const [allowed, denied] = await Promise.all([ownerPage.goto(route), strangerPage.goto(route)]);
      expect(allowed?.status()).toBe(200);
      expect(denied?.status()).toBe(404);
      expect(denied?.headers()["cache-control"]).toContain("no-store");
      await expect(ownerPage.getByText("Order #OWNER-ONLY")).toBeVisible();
      await expect(strangerPage.getByText("Order #OWNER-ONLY")).toHaveCount(0);
      await expect(strangerPage.getByText("Private Fixture Address")).toHaveCount(0);
    }
    await Promise.all([ownerPage.goto("/account/orders"), strangerPage.goto("/account/orders")]);
    await expect(ownerPage.locator(`a[href="${route}"]`)).toBeVisible();
    await expect(strangerPage.locator(`a[href="${route}"]`)).toHaveCount(0);
  } finally {
    await Promise.all([owner.close(), stranger.close()]);
  }
});

test("storefront category navigation and guest wishlist survive client transitions", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Fixture category", exact: true }).click();
  await expect(page).toHaveURL(/category=fixture-category/);
  await expect(page.getByRole("link", { name: "View details for Fixture Category Item" })).toBeVisible();
  await expect(page.getByRole("link", { name: "View details for Fixture Reserved Item" })).toHaveCount(0);
  await page.getByRole("button", { name: "Add to wishlist", exact: true }).click();
  await expect(page.getByRole("button", { name: "Remove from wishlist", exact: true })).toBeVisible();
  await page.goto("/wishlist");
  await expect(page.getByRole("heading", { name: "Saved Wishlist (1)" })).toBeVisible();
  await expect(page.getByText("Fixture Category Item", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Saved Wishlist (1)" })).toBeVisible();
});

test("password recovery redeems a synthetic link once and invalidates the original session", async ({ page }) => {
  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill("unregistered-recovery@example.test");
  await page.getByRole("button", { name: "Request reset link" }).click();
  await expect(page.getByRole("status")).toHaveText(/check your inbox/i);

  await page.goto("/login");
  await page.locator('[name="email"]').fill("recovery-browser@example.test");
  await page.locator('[name="password"]').fill("fixture-old-browser-password");
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/account$/);

  const recoveryToken = process.env.SHOP_E2E_RESET_TOKEN;
  if (!recoveryToken) throw new Error("Synthetic recovery fixture missing");
  const resetUrl = `/reset-password#${recoveryToken}`;
  await page.goto(resetUrl);
  await page.getByLabel("New password").fill("fixture-new-browser-password");
  await page.getByRole("button", { name: "Reset password" }).click();
  await expect(page.getByRole("status")).toHaveText(/request completed/i);
  await page.goto("/account");
  await expect(page).toHaveURL(/\/login/);

  await page.goto(resetUrl);
  await page.getByLabel("New password").fill("fixture-other-browser-password");
  await page.getByRole("button", { name: "Reset password" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /link could not be used/i })).toBeVisible();

  await page.goto("/login");
  await page.locator('[name="email"]').fill("recovery-browser@example.test");
  await page.locator('[name="password"]').fill("fixture-new-browser-password");
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/account$/);
});

test("the merchant refund page records a fixture commitment and releases it on decline", async ({ page }) => {
  await page.goto("/admin/refunds");
  await signInStaff(page, "FINANCE");
  await expect(page).toHaveURL(/\/admin\/refunds$/);
  await page.goto("/admin/refunds?order=fixture-return-order");
  await expect(page.getByText("Stripe refund execution is disabled in this environment.")).toBeVisible();
  await expect(page.getByText("1200 USD minor units available.")).toBeVisible();

  await page.getByLabel("Amount in minor units").fill("325");
  await page.getByLabel("I reviewed the amount and reason").check();
  await page.getByRole("button", { name: "Record refund request" }).click();
  await expect(page.getByText("Refund request recorded for approval.")).toBeVisible();
  await expect(page.getByText("RETURN-BROWSER · 325 USD minor units · requested")).toBeVisible();
  await expect(page.getByText("875 USD minor units available.")).toBeVisible();
  await expect(page.getByText("Review approval")).toHaveCount(0);

  await page.getByText("Decline this request").click();
  await page.getByLabel("Private reason").fill("Fixture decline after verifying the original commitment.");
  await page.getByLabel("Release this commitment").check();
  await page.getByRole("button", { name: "Decline refund request" }).click();
  await expect(page.getByText("1200 USD minor units available.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("RETURN-BROWSER · 325 USD minor units · rejected")).toBeVisible();
});

test("a manager can read the customer directory while owner-only routes stay private", async ({ page }) => {
  await page.goto("/admin/customers");
  await signInStaff(page, "MANAGER");
  await expect(page).toHaveURL(/\/admin\/customers$/);
  await expect(page.getByRole("heading", { name: "Customers", exact: true })).toBeVisible();
  const denied = await page.goto("/admin/staff");
  expect(denied?.status()).toBe(404);
  expect(denied?.headers()["cache-control"]).toContain("no-store");
  await expect(page.getByRole("heading", { name: "Staff", exact: true })).toHaveCount(0);
});

test("existing owner activates securely, replaces a lost authenticator and signs out everywhere", async ({ page }) => {
  const staff = staffFixture("ACTIVATE");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin");
  await enterStaffPassword(page, staff);
  await expect(page.getByRole("heading", { name: "Activate your staff account" })).toBeVisible();
  expect((await page.request.get("/api/admin/exports?type=sales")).status()).toBe(404);
  await page.getByLabel("Activation code").fill(staff.activation!);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const seed = await page.getByTestId("mfa-setup-key").innerText();
  const step = Math.floor(Date.now() / 30_000);
  const eligible = new Set([codeFor(seed, step), codeFor(seed, step - 1)]);
  const invalid = ["000000", "000001", "000002"].find(candidate => !eligible.has(candidate));
  await page.getByLabel("Authenticator code").fill(invalid!);
  await page.getByRole("button", { name: "Confirm authenticator" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Verification failed" })).toBeVisible();
  await page.getByLabel("Authenticator code").fill(codeFor(seed));
  await page.getByRole("button", { name: "Confirm authenticator" }).click();
  const receipt = page.getByRole("status");
  await expect(receipt).toContainText("Save these recovery codes offline");
  const recoveryCode = (await receipt.innerText()).match(/[a-f0-9]{4}(?:-[a-f0-9]{4}){7}/)?.[0];
  if (!recoveryCode) throw new Error("Recovery codes missing");
  await page.getByRole("link", { name: "Continue to merchant dashboard" }).click();
  await page.getByRole("button", { name: "Sign Out" }).click();
  await enterStaffPassword(page, staff);

  await page.getByText("Use a recovery code").click();
  await page.getByLabel("Recovery code").fill(recoveryCode);
  await page.getByRole("button", { name: "Use recovery code" }).click();
  const replacement = await page.getByTestId("mfa-setup-key").innerText();
  expect(replacement).not.toBe(seed);
  expect((await page.request.get("/api/admin/exports?type=sales")).status()).toBe(404);
  await page.getByLabel("Authenticator code").fill(codeFor(replacement));
  await page.getByRole("button", { name: "Confirm authenticator" }).click();
  await expect(receipt).toContainText("Save these recovery codes offline");
  await page.goto("/admin/staff/security");
  await expect(page.getByText("Current session")).toBeVisible();
  await page.getByRole("button", { name: "Sign out everywhere" }).click();
  await expect(page).toHaveURL(/\/admin\/login$/);
  expect((await page.request.get("/api/admin/exports?type=sales")).status()).toBe(404);
});

test("cancels an in-progress authenticator replacement and signs out the originating browser", async ({ page, context }) => {
  await page.goto("/admin/login");
  await signInStaff(page, "OWNER");
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto("/admin/staff/security");
  const section = page.locator("details").filter({ has: page.getByText("Replace authenticator", { exact: true }) });
  await section.locator("summary").click();
  await freshCredentials(section, staffFixture("OWNER"));
  await section.getByRole("button", { name: "Begin replacement" }).click();
  await expect(page.getByRole("heading", { name: "Set up your authenticator" })).toBeVisible();
  const current = (await context.cookies()).filter(cookie =>
    cookie.name === "shop_staff_challenge" || cookie.name === "shop_staff_session");
  expect(current).toHaveLength(2);

  await page.getByRole("button", { name: "Cancel and sign out" }).click();
  await expect(page).toHaveURL(/\/admin\/login$/);
  await context.addCookies(current);
  await page.goto("/admin/login/verify");
  await expect(page).toHaveURL(/\/admin\/login$/);
  expect((await page.request.get("/api/admin/exports?type=sales")).status()).toBe(404);
});

test("rejects the USD editor already open when an owner reprices the store in INR", async ({ page, context }) => {
  const { DatabaseSync } = await import("node:sqlite");
  const target = process.env.DATABASE_URL;
  if (process.env.SHOP_ENV !== "browser-fixture" || !target?.startsWith("file:") ||
      !/[/\\]shop-auth-e2e-[^/\\]+[/\\]auth\.db$/.test(target)) throw new Error("Disposable browser fixture required.");
  const db = new DatabaseSync(target.slice(5));
  let selected: { id: string; price_in_cents: number; currency: string };
  let productPlan: { id: string; price: number; compareAt: null }[];
  let disabledCoupons: string[];
  try {
    // Close the intentionally outstanding USD stock fixture so the browser can exercise intentional cutover.
    db.exec(`BEGIN;
      UPDATE products SET reserved_count = 0 WHERE id IN (SELECT product_id FROM stock_reservations WHERE attempt_id = 'browser-stock-hold');
      UPDATE stock_reservations SET status = 'RELEASED' WHERE attempt_id = 'browser-stock-hold';
      UPDATE checkout_attempts SET status = 'CANCELLED' WHERE id = 'browser-stock-hold';
      COMMIT;`);
    selected = db.prepare("SELECT id, price_in_cents, currency FROM products WHERE slug='fixture-cart'").get() as typeof selected;
    const active = db.prepare("SELECT id FROM products WHERE is_active AND currency='usd'").all();
    productPlan = active.map(row => ({ id: String(row.id), price: 169_900, compareAt: null }));
    disabledCoupons = db.prepare(`SELECT code FROM coupons WHERE is_active AND currency='usd'
      AND (discount_type='FIXED' OR min_order_in_cents > 0)`).all().map(row => String(row.code));
  } finally { db.close(); }

  const detail = `/admin/products/${selected.id}`;
  await page.goto(detail);
  await signInStaff(page, "OWNER");
  await expect(page).toHaveURL(new RegExp(`/admin/products/${selected.id}$`));
  await expect(page.getByLabel("Price (USD)")).toHaveValue((selected.price_in_cents / 100).toFixed(2));
  const other = await context.newPage();
  try {
    await other.goto("/admin/settings/india");
    await other.getByLabel("Configuration JSON").fill(JSON.stringify({
      merchant: { legalName: "Browser fixture", tradeName: "", registration: "UNREGISTERED", gstin: "", supplierState: "27",
        dispatchState: "27", registeredAddress: "Synthetic Mumbai address", dispatchAddress: "Synthetic Mumbai address",
        priceMode: "EXCLUSIVE", invoicePrefix: "SIM", eInvoice: "B2C_OUTSIDE_MANDATE" },
      shipping: { coverageReference: "Browser cutover fixture", excludedPins: [], zones: [{
        name: "Mumbai fixture", state: "27", priority: 1, pins: ["400001"], ranges: [], price: 0, freeAt: null, estimatedDays: [2, 4],
      }] },
    }));
    await other.getByLabel("Optional USD catalog cutover plan").fill(JSON.stringify({
      confirm: "REPRICE USD CATALOG IN INR", products: productPlan, disableCouponCodes: disabledCoupons,
    }));
    await freshCredentials(other, staffFixture("OWNER"));
    await other.getByRole("button", { name: "Save Indian commerce settings" }).click();
    await expect(other.getByText("Indian commerce configuration saved.", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Save listing" }).click();
    await expect(page.getByText(/Reload this product before saving/)).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Price (INR)")).toHaveValue("1699.00");
  } finally { await other.close(); }
});

async function expectStaticMarquee(locator: Locator, message: string) {
  await expect(locator.locator(".shop-marquee-lane")).toHaveCSS("animation-name", "none");
  await expect(locator.locator(".shop-marquee-lane > span").first()).toHaveText(message);
  await expect.poll(() => locator.evaluate(node => {
    const text = node.querySelector(".shop-marquee-lane > span");
    if (!text) return false;
    const bounds = node.getBoundingClientRect();
    return Array.from(text.getClientRects()).every(line => line.left >= bounds.left - 1 && line.right <= bounds.right + 1);
  })).toBe(true);
}

test("publishes a private storefront draft with fresh MFA and honest mobile preview", async ({ page, browser, baseURL }) => {
  await page.goto("/admin/settings/branding");
  await signInStaff(page, "OWNER");
  await expect(page.getByRole("heading", { name: "Storefront studio" })).toBeVisible();
  await page.getByLabel("Store name").fill("Harbor and Field");
  await page.getByLabel("Hero headline").fill("Considered objects.");
  const exported = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export profile JSON" }).click();
  const profile = await exported;
  expect(profile.suggestedFilename()).toBe("shop-storefront-profile-v1.json");
  const file = await profile.path();
  if (!file) throw new Error("Profile export unavailable");
  await page.getByLabel("Hero headline").fill("Unsaved local change");
  await page.getByLabel("Import profile JSON").setInputFiles(file);
  await expect(page.getByRole("status").filter({ hasText: "Profile loaded." })).toBeVisible();
  await expect(page.getByLabel("Hero headline")).toHaveValue("Considered objects.");
  const upload = await sharp({ create: { width: 96, height: 96, channels: 3, background: "#222423" } }).png().toBuffer();
  await page.getByLabel("Choose image").setInputFiles({ name: "fixture.png", mimeType: "image/png", buffer: upload });
  await page.getByRole("button", { name: "Upload image" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Image added to the private library." })).toBeVisible();
  const logo = page.getByRole("group", { name: "Logo", exact: true });
  await logo.getByRole("combobox").selectOption({ index: 1 });
  await logo.getByLabel("Alternative text").fill("Fixture brand mark");
  const uploadedId = await logo.getByRole("combobox").inputValue();
  await page.getByRole("button", { name: "Navigation and footer" }).click();
  await page.getByRole("button", { name: "Add navigation link" }).click();
  await page.getByLabel("Link title").fill("Visit the collection");
  await page.getByLabel("Destination").fill("/#catalog");
  await page.getByLabel("Footer message").fill("Made for the everyday journey.");
  await page.getByRole("button", { name: "Homepage", exact: true }).click();
  await page.getByLabel("Story headline").fill("The Harbor story");
  await page.getByLabel("Marquee message").fill("M".repeat(100));
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Draft saved." })).toBeVisible();

  const guest = await browser.newContext({ baseURL });
  try {
    const shopper = await guest.newPage();
    await shopper.goto("/");
    await expect(shopper.getByRole("heading", { name: "Considered objects." })).toHaveCount(0);
    const privatePreview = await guest.request.get("/admin/settings/branding/preview", { maxRedirects: 0 });
    expect(privatePreview.status()).toBe(307);
    expect((await guest.request.get(`/brand-assets/${uploadedId}`)).status()).toBe(404);
    const optimizer = new URLSearchParams({ url: `/admin/settings/branding/assets/${uploadedId}`, w: "128", q: "75" });
    expect((await guest.request.get(`/_next/image?${optimizer}`)).ok()).toBe(false);

    await page.getByRole("link", { name: "Preview saved draft" }).click();
    await page.getByRole("link", { name: "Mobile", exact: true }).click();
    const frame = page.frameLocator('iframe[title="Private storefront preview"]');
    await expect(frame.getByRole("heading", { name: "Considered objects." })).toBeVisible();
    const preview = await page.request.get("/admin/settings/branding/preview");
    expect(preview.headers()["x-frame-options"]).toBe("SAMEORIGIN");
    expect(preview.headers()["content-security-policy"]).toContain("frame-ancestors 'self'");
    expect(preview.headers()["cache-control"]).toContain("no-store");
    expect(preview.headers()["x-robots-tag"]).toBe("noindex, nofollow");
    await expect(frame.getByRole("button", { name: "Add to Cart" })).toHaveCount(0);
    await expect(page.locator("iframe")).toHaveCSS("max-width", "390px");
    await expect.poll(() => frame.locator("html").evaluate(element => element.clientWidth)).toBeLessThanOrEqual(390);
    await expect(frame.getByRole("link", { name: "Overview", exact: true })).toHaveCount(0);
    await expect(frame.getByRole("button", { name: "Open shopping cart" })).toHaveCount(0);
    await expect(frame.getByAltText("Fixture brand mark")).toBeVisible();
    await expect(frame.locator('img[alt="Fixture brand mark"]')).toHaveAttribute("src", `/admin/settings/branding/assets/${uploadedId}`);
    await frame.getByText("Menu", { exact: true }).click();
    await expect(frame.getByText("Visit the collection", { exact: true })).toBeVisible();
    await expect(frame.getByRole("link", { name: "Visit the collection" })).toHaveCount(0);
    await expect(frame.getByRole("heading", { name: "Fixture Category Item" })).toBeAttached();
    await expect(frame.getByRole("heading", { name: "The Harbor story" })).toBeAttached();
    await expect(frame.getByText("Made for the everyday journey.")).toBeAttached();
    await expect(frame.locator("form")).toHaveCount(0);
    await expect(frame.getByRole("button", { name: "Add to wishlist" }).first()).toBeDisabled();
    await page.getByRole("link", { name: "Reduced motion", exact: true }).click();
    await expect(frame.locator('.shop-public[data-motion="reduced"]')).toBeAttached();
    await expectStaticMarquee(frame.locator(".shop-marquee"), "M".repeat(100));
    await expect(frame.getByRole("heading", { name: "Considered objects." })).toBeVisible();
    await page.getByRole("link", { name: "Return to editor" }).click();
    const publication = page.getByRole("region", { name: "Publication" });
    await freshCredentials(publication, staffFixture("OWNER"));
    await publication.getByRole("button", { name: "Apply publication" }).click();
    await expect(page.getByRole("status").filter({ hasText: "The public storefront was updated." })).toBeVisible();
    await shopper.reload();
    await expect(shopper.getByRole("heading", { name: "Considered objects." })).toBeVisible();
    const publicImage = await guest.request.get(`/brand-assets/${uploadedId}`);
    expect(publicImage.status()).toBe(200);
    expect(publicImage.headers()["content-type"]).toBe("image/webp");
    await shopper.goto("/products/fixture-category-item");
    await expect(shopper.locator('meta[property="og:title"]')).toHaveAttribute("content", "Fixture Category Item | Harbor and Field");
    await expect(shopper.locator('meta[property="og:site_name"]')).toHaveAttribute("content", "Harbor and Field");
    await expect(shopper.locator('meta[name="twitter:title"]')).toHaveAttribute("content", "Fixture Category Item | Harbor and Field");
    await expect(shopper.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/products\/fixture-category-item$/);
    for (const settings of [
      { reducedMotion: "reduce" as const },
      { javaScriptEnabled: false },
      { brokenObserver: true },
      { storedPreference: true },
    ]) {
      const { brokenObserver, storedPreference, ...options } = settings;
      const staticShop = await browser.newContext({ baseURL, ...options });
      try {
        if (brokenObserver) await staticShop.addInitScript(() => { Reflect.deleteProperty(window, "IntersectionObserver"); });
        if (storedPreference) await staticShop.addInitScript(() => localStorage.setItem("shop-motion", "reduced"));
        const store = await staticShop.newPage();
        await store.goto("/");
        if (storedPreference) await expect(store.locator("html")).toHaveAttribute("data-motion", "reduced");
        for (const width of [320, 390, 768, 1440]) {
          await store.setViewportSize({ width, height: 900 });
          await expectStaticMarquee(store.locator(".shop-marquee"), "M".repeat(100));
        }
      } finally { await staticShop.close(); }
    }
  } finally { await guest.close(); }
});

test("preserves acknowledged draft versions across invalid saves and rejects a second staff session's stale draft", async ({ page, browser, baseURL }) => {
  await page.goto("/admin/settings/branding");
  await signInStaff(page, "OWNER");
  await expect(page.getByRole("heading", { name: "Storefront studio" })).toBeVisible();
  const second = await browser.newContext({ baseURL });
  try {
    const other = await second.newPage();
    await other.goto("/admin/settings/branding");
    const secondStaff = staffFixture("OWNER_SECOND");
    await enterStaffPassword(other, secondStaff);
    await other.getByLabel("Authenticator code").fill(codeFor(secondStaff.seed!));
    await other.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(other.getByRole("heading", { name: "Storefront studio" })).toBeVisible();
    const headline = page.getByLabel("Hero headline");
    const save = page.getByRole("button", { name: "Save draft" });
    const saved = page.getByRole("status").filter({ hasText: "Draft saved." });
    const version = page.locator('form').filter({ has: save }).locator('input[name="version"]');
    const initial = Number(await version.inputValue());
    await headline.fill("First acknowledged version");
    await save.click();
    await expect(saved).toBeVisible();
    await expect(version).toHaveValue(String(initial + 1));

    await headline.fill("");
    await save.click();
    await expect(page.getByRole("alert").filter({ hasText: /too small|at least/i })).toBeVisible();
    await expect(version).toHaveValue(String(initial + 1));
    await headline.fill("Corrected version");
    await save.click();
    await expect(saved).toBeVisible();
    await expect(version).toHaveValue(String(initial + 2));
    await headline.fill("Newest acknowledged version");
    await save.click();
    await expect(version).toHaveValue(String(initial + 3));

    await other.getByLabel("Hero headline").fill("Stale session must not write");
    await other.getByRole("button", { name: "Save draft" }).click();
    await expect(other.getByRole("alert").filter({ hasText: "The draft changed. Reload" })).toBeVisible();
    await other.reload();
    await expect(other.getByLabel("Hero headline")).toHaveValue("Newest acknowledged version");
    await other.getByRole("button", { name: "Homepage", exact: true }).click();
    await other.getByLabel("Marquee message").fill("M".repeat(100));
    await other.getByRole("button", { name: "Appearance" }).click();
    await other.getByLabel("Hero entrance and scroll").uncheck();
    await other.getByLabel("Moving marquee").uncheck();
    await other.getByRole("button", { name: "Save draft" }).click();
    await expect(other.getByRole("status").filter({ hasText: "Draft saved." })).toBeVisible();
    await other.goto("/admin/settings/branding/preview");
    await expect(other.locator("[data-hero-copy],[data-assembly],[data-hero-card]")).toHaveCount(0);
    await expect(other.locator("[data-stage-wash],.shop-stamp,.shop-dial").last()).toBeAttached();
    await expectStaticMarquee(other.locator(".shop-marquee"), "M".repeat(100));

    await other.goto("/admin/settings/branding");
    await other.getByRole("button", { name: "Appearance" }).click();
    await other.getByLabel("Hero entrance and scroll").check();
    await other.getByLabel("Moving marquee").check();
    await other.getByLabel("Scroll-driven collection").uncheck();
    await other.getByLabel("Decorative accents and reveals").uncheck();
    await other.getByLabel("Pointer effects on fine pointers").uncheck();
    await other.getByRole("button", { name: "Save draft" }).click();
    await expect(other.getByRole("status").filter({ hasText: "Draft saved." })).toBeVisible();
    await other.goto("/admin/settings/branding/preview");
    await expect(other.locator("[data-hero-copy]")).toHaveCount(1);
    await other.getByRole("link", { name: "Explore the collection", exact: true }).hover();
    await expect(other.locator("[data-pointer-ready],[data-pointer-live]")).toHaveCount(0);
    await expect(other.locator("[data-horizontal],[data-reveal],[data-stage-wash],.shop-stamp,.shop-dial")).toHaveCount(0);
    await expect(other.locator(".shop-marquee")).toHaveAttribute("data-ready", "true");
  } finally { await second.close(); }
});

test("reclaims an unused private storefront image with fresh MFA", async ({ page }) => {
  await page.goto("/admin/settings/branding");
  await signInStaff(page, "OWNER");
  const bytes = await sharp({ create: { width: 20, height: 21, channels: 3, background: "#75decc" } }).png().toBuffer();
  await page.getByLabel("Choose image").setInputFiles({ name: "unused.png", mimeType: "image/png", buffer: bytes });
  await page.getByRole("button", { name: "Upload image" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Image added to the private library." })).toBeVisible();
  const reclamation = page.locator("details").filter({ hasText: "Reclaim an unused image" });
  await reclamation.locator("summary").click();
  const assets = reclamation.getByLabel("Unpublished image");
  const id = await assets.locator("option").filter({ hasText: "20 × 21" }).getAttribute("value");
  if (!id) throw new Error("Reclamation fixture missing");
  await assets.selectOption(id);
  expect((await page.request.get(`/admin/settings/branding/assets/${id}`)).status()).toBe(200);
  await freshCredentials(reclamation, staffFixture("OWNER"));
  await reclamation.getByRole("button", { name: "Reclaim selected image" }).click();
  await expect.poll(async () => (await page.request.get(`/admin/settings/branding/assets/${id}`)).status()).toBe(404);
});

test("crossfades only an approved catalog alternate after fine-pointer entry", async ({ page }) => {
  await page.route("**/_next/image?*", route => route.continue());
  await page.goto("/?category=fixture-category#catalog");
  const card = page.getByRole("link", { name: "View details for Fixture Category Item" });
  await expect(page.locator(".shop-catalog")).toHaveAttribute("data-pointer-ready", "true");
  await expect(card.locator(".shop-card-alternate")).toHaveCount(0);
  await card.hover({ position: { x: 12, y: 30 } });
  const alternate = card.locator(".shop-card-alternate");
  await expect(alternate).toHaveAttribute("src", /backpack\.webp/);
  await expect(alternate).toHaveAttribute("data-ready", "true");
  await expect(alternate).toHaveCSS("opacity", "1");
  await expect(card.locator(".shop-card-visual")).not.toHaveCSS("transform", "none");
  await page.mouse.move(2, 2);
  await expect(card).not.toHaveAttribute("data-pointer-live");
  await expect(alternate).toHaveCSS("opacity", "0");
  await expect(card.locator(".shop-card-visual")).toHaveCSS("transform", "none");
});
