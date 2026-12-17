import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { Secret, TOTP } from "otpauth";
import { expect, test, type Page } from "@playwright/test";

const credentialDirectory = () => join(process.env.SHOP_INDIA_E2E_HOME!, ".local", "share", "shop-demo");
async function credentials(profile: string) {
  const roster = JSON.parse(await readFile(join(credentialDirectory(), "india-demo.json"), "utf8"));
  return roster[profile] as { email: string; password: string };
}

async function signInCustomer(page: Page, profile: string) {
  const user = await credentials(profile);
  await page.goto("/login");
  await page.locator('[name=email]').fill(user.email);
  await page.locator('[name=password]').fill(user.password);
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

async function addIndianAddress(page: Page, state: string, pin: string, city: string) {
  await page.goto("/account/addresses");
  const form = page.getByRole("form", { name: "Add Indian address" });
  await form.getByLabel("Full name").fill("Synthetic Browser Shopper");
  await form.getByLabel("Mobile").fill("98765 43210");
  await form.getByLabel("Street address").fill("42 Demo Street");
  await form.getByLabel("Locality").fill("Fixture Locality");
  await form.getByLabel("City", { exact: true }).fill(city);
  await form.getByLabel("State or union territory").selectOption(state);
  await form.getByLabel("PIN code").fill(pin);
  await form.getByRole("button", { name: "Save address" }).click();
  await expect(form.getByRole("status")).toHaveText("Address saved.");
}

async function cartCheckout(page: Page, quantity = 1) {
  await page.goto("/products/india-demo-moss-fleece-hoodie");
  await expect(page.getByText("₹699.00", { exact: true })).toBeVisible();
  for (let count = 1; count < quantity; count++) await page.getByRole("button", { name: "Increase quantity" }).click();
  await page.getByRole("button", { name: "Add to Cart", exact: true }).click();
  await page.getByRole("button", { name: "Close shopping cart" }).click();
  await page.goto("/checkout");
}

function codeFor(seed: string, step: number) {
  return new TOTP({ secret: Secret.fromBase32(seed) }).generate({ timestamp: step * 30_000 });
}

async function freshCodeAfter(seed: string, previousStep = -1) {
  const now = Date.now();
  const current = Math.floor(now / 30_000);
  const next = Math.max(current + (30_000 - now % 30_000 < 5_000 ? 1 : 0), previousStep + 1);
  if (next > current) await new Promise(resolve => setTimeout(resolve, next * 30_000 - now + 100));
  const step = Math.floor(Date.now() / 30_000);
  return { step, code: codeFor(seed, step) };
}

async function enrollStaff(page: Page, role = "administrator") {
  const owner = role === "administrator" ? await credentials(role) :
    JSON.parse(await readFile(join(credentialDirectory(), "india-demo-staff.json"), "utf8"))[role] as Awaited<ReturnType<typeof credentials>>;
  const activationFile = (await readdir(credentialDirectory())).find(file => file.startsWith("india-demo-activation-"));
  if (!activationFile) throw new Error("Browser fixture activation is unavailable.");
  const codes = JSON.parse(await readFile(join(credentialDirectory(), activationFile), "utf8"));
  await page.goto("/admin/login");
  await page.getByLabel("Administrator Email").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in to Dashboard" }).click();
  await expect(page).toHaveURL(/\/admin\/login\/verify$/);
  await page.getByLabel("Activation code").fill(codes[owner.email]);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const seed = await page.getByTestId("mfa-setup-key").innerText();
  const remaining = 30_000 - Date.now() % 30_000;
  if (remaining < 3_000) await new Promise(resolve => setTimeout(resolve, remaining + 100));
  const step = Math.floor(Date.now() / 30_000) - 1;
  await page.getByLabel("Authenticator code").fill(codeFor(seed, step));
  await page.getByRole("button", { name: "Confirm authenticator" }).click();
  await page.getByRole("link", { name: "Continue to merchant dashboard" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  return { ...owner, seed };
}

test.beforeEach(async ({ context, baseURL }) => {
  await context.route("**/*", route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
});

test("shows mobile INR pricing, unsupported PIN feedback and inter-state GST", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await cartCheckout(page);
  const form = page.getByRole("form", { name: "Indian delivery quote" });
  await form.getByLabel("State or union territory").selectOption("29");
  await form.getByLabel("PIN code").fill("400001");
  await form.getByRole("button", { name: "Check delivery" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Delivery is unavailable" })).toBeVisible();
  await form.getByLabel("PIN code").fill("560001");
  await form.getByRole("button", { name: "Check delivery" }).click();
  await expect(page.getByText("IGST", { exact: true })).toBeVisible();
  await expect(page.getByText("₹838.95", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Place synthetic order" })).toBeDisabled();
});

test("rehearses Indian checkout, protected invoice, settings, refund and credit note in the browser", async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const staff = await browser.newContext({ baseURL });
  const stranger = await browser.newContext({ baseURL });
  const finance = await browser.newContext({ baseURL });
  try {
    await signInCustomer(page, "returning");
    await addIndianAddress(page, "27", "400001", "Mumbai");
    await cartCheckout(page, 3);
    await page.getByLabel("Saved Indian address").selectOption({ label: "Synthetic Browser Shopper · Mumbai 400001" });
    await expect(page.getByText("CGST", { exact: true })).toBeVisible();
    await expect(page.getByText("SGST", { exact: true })).toBeVisible();
    await expect(page.getByText("₹2,201.85", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Place synthetic order" }).click();
    await expect(page).toHaveURL(/\/orders\/[a-z0-9]+$/);
    const orderUrl = page.url();
    const displayOrder = (await page.getByRole("heading", { name: /^Order #DEMO-IN-/ }).textContent())!.trim().replace("Order #", "");
    await expect(page.getByText("Synthetic order total", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Financial documents" })).toHaveCount(0);
    const portal = await staff.newPage();
    const owner = await enrollStaff(portal);
    await portal.goto(`/admin/orders?q=${encodeURIComponent(displayOrder)}`);
    const row = portal.getByRole("row").filter({ hasText: displayOrder }).first();
    for (const [value, status] of [["PROCESSING", "processing"], ["READY_TO_SHIP", "ready to ship"], ["SHIPPED", "shipped"]]) {
      const editor = row.locator("details").filter({ has: portal.getByText("Change fulfillment", { exact: true }) });
      if (await editor.getAttribute("open") === null) await editor.locator("summary").click();
      await editor.getByLabel("Next status").selectOption(value);
      await editor.getByLabel("Private staff note").fill("Synthetic dispatch fixture");
      if (value === "SHIPPED") {
        await editor.getByLabel("Carrier").selectOption("India Post");
        await editor.getByLabel("Tracking reference").fill("DEMO-TRACK-INDIA");
      }
      await editor.getByLabel("Confirm change").check();
      await editor.getByRole("button", { name: "Save fulfillment" }).click();
      await expect(row.getByText(status, { exact: true })).toBeVisible();
    }
    await page.goto(orderUrl);
    await page.getByRole("link", { name: /tax invoice/ }).click();
    await expect(page.getByRole("heading", { name: /Tax invoice SIM/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Print or save as PDF" })).toBeVisible();
    const privateInvoice = page.url();
    const other = await stranger.newPage();
    expect((await other.goto(privateInvoice))?.status()).toBe(404);
    await signInCustomer(other, "access-check");
    expect((await other.goto(privateInvoice))?.status()).toBe(404);

    await portal.goto("/admin/settings/india");
    const input = portal.getByLabel("Configuration JSON");
    const config = JSON.parse(await input.inputValue());
    config.merchant.tradeName = "Synthetic India Browser Store";
    config.shipping.zones[0].estimatedDays = [3, 4];
    await input.fill(JSON.stringify(config));
    await portal.getByLabel("Your current password").first().fill(owner.password);
    const settingsCode = await freshCodeAfter(owner.seed);
    await portal.getByLabel("Authenticator code").first().fill(settingsCode.code);
    await portal.getByRole("button", { name: "Save Indian commerce settings" }).click();
    await expect(portal.getByText("Indian commerce configuration saved.", { exact: true })).toBeVisible();
    const orderId = new URL(orderUrl).pathname.split("/").at(-1);
    await portal.goto(`/admin/orders?q=${encodeURIComponent(displayOrder)}`);
    const shipped = portal.getByRole("row").filter({ hasText: displayOrder }).first();
    const delivery = shipped.locator("details").filter({ has: portal.getByText("Change fulfillment", { exact: true }) });
    await delivery.locator("summary").click();
    await delivery.getByLabel("Next status").selectOption("DELIVERED");
    await delivery.getByLabel("Confirm change").check();
    await delivery.getByRole("button", { name: "Save fulfillment" }).click();
    await expect(shipped.getByText("delivered", { exact: true })).toBeVisible();
    await page.goto(orderUrl);
    await page.getByText("Request a return", { exact: true }).click();
    await page.getByRole("spinbutton").fill("1");
    await page.getByRole("button", { name: "Submit return request" }).click();
    await expect(page.getByText("Return request received for merchant review.")).toBeVisible();

    await portal.goto("/admin/returns");
    const returned = portal.locator("article").filter({ hasText: displayOrder }).first();
    for (const status of ["approved", "awaiting return", "received"]) {
      const decision = returned.locator("details").filter({ has: portal.getByText("Record a decision", { exact: true }) });
      if (await decision.getAttribute("open") === null) await decision.locator("summary").click();
      await decision.locator('input[name=reason]').fill("Synthetic return received for review");
      await decision.getByRole("button", { name: "Save decision" }).click();
      await expect(returned.getByRole("heading")).toContainText(status);
    }
    await returned.getByText("Inspect item", { exact: true }).click();
    await returned.getByLabel("Received units").fill("1");
    await returned.getByLabel("Disposition").selectOption("RESELLABLE");
    await returned.getByLabel("Staff inspection reason").fill("Synthetic inspection");
    await returned.getByRole("button", { name: "Save inspection" }).click();
    await expect(returned.getByText(/1 received/)).toBeVisible();
    const decision = returned.locator("details").filter({ has: portal.getByText("Record a decision", { exact: true }) });
    if (await decision.getAttribute("open") === null) await decision.locator("summary").click();
    await decision.locator('input[name=reason]').fill("Synthetic inspection complete");
    await decision.getByRole("button", { name: "Save decision" }).click();
    await expect(returned.getByRole("heading")).toContainText("inspected");
    const returnId = (await returned.getByText(/Return reference /).textContent())!.replace("Return reference ", "");

    await portal.goto(`/admin/refunds?order=${orderId}`);
    await portal.getByLabel("Amount in minor units").fill("73394");
    await portal.locator('select[name="reason"]').selectOption("RETURN");
    await portal.getByLabel("I reviewed the amount and reason").check();
    await portal.getByRole("button", { name: "Record refund request" }).click();
    await expect(portal.getByText("Refund request recorded for approval.")).toBeVisible();
    const refundId = (await portal.getByText(/Refund reference /).first().textContent())!.replace("Refund reference ", "");
    const review = await finance.newPage();
    const financeUser = await enrollStaff(review, "finance");
    await review.goto(`/admin/refunds?order=${orderId}`);
    await review.getByText("Review approval", { exact: true }).click();
    await review.getByLabel("Your current password").fill(financeUser.password);
    await review.getByLabel("Authenticator code").fill(codeFor(financeUser.seed, Math.floor(Date.now() / 30_000)));
    await review.getByLabel("Approve this exact amount").check();
    await review.getByRole("button", { name: "Confirm synthetic refund" }).click();
    await expect(review.getByText(/73394 INR minor units · succeeded/)).toBeVisible();

    await portal.goto("/admin/financial-documents");
    await portal.getByLabel("Return reference").fill(returnId);
    await portal.getByLabel("Refund reference").fill(refundId);
    await portal.getByLabel("Your current password").fill(owner.password);
    const creditCode = await freshCodeAfter(owner.seed, settingsCode.step);
    await portal.getByLabel("Authenticator code").fill(creditCode.code);
    await portal.getByRole("button", { name: "Issue synthetic credit note" }).click();
    await expect(portal.getByText("Synthetic credit note issued.")).toBeVisible();
    await page.goto(orderUrl);
    await page.getByRole("link", { name: /credit note/ }).click();
    await expect(page.getByRole("heading", { name: /Credit note SIM/ })).toBeVisible();
    await expect(page.getByText("₹733.94", { exact: true }).last()).toBeVisible();

  } finally {
    await Promise.allSettled([staff.close(), stranger.close(), finance.close()]);
  }
});

test("preserves historical USD and provisions synthetic intra-state and inter-state documents", async ({ page }) => {
  await signInCustomer(page, "returning");
  await page.goto("/account/orders");
  await expect(page.getByText("$68.00", { exact: true })).toBeVisible();
  for (const [profile, tax] of [["frequent", "CGST"], ["pending", "IGST"]]) {
    await page.context().clearCookies();
    await signInCustomer(page, profile);
    await page.goto("/account/orders");
    const fixtureOrder = page.getByRole("article").filter({ hasText: /#DEMO-IN-/ });
    await fixtureOrder.getByRole("link", { name: "View Tracking & Receipt" }).click();
    await page.getByRole("link", { name: /tax invoice/ }).click();
    await expect(page.getByText(tax, { exact: true })).toBeVisible();
  }
});

test("runs bounded editorial scrolling and retains a static mobile catalog", async ({ page, browser, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Good things for everyday." })).toBeVisible();
  const stage = page.locator("[data-horizontal]");
  await expect(stage).toHaveAttribute("data-enhanced", "true");
  const card = page.locator("[data-hero-card]").first();
  const before = await card.evaluate(node => getComputedStyle(node).transform);
  await page.evaluate(() => window.scrollTo(0, 420));
  await expect.poll(() => card.evaluate(node => getComputedStyle(node).transform)).not.toBe(before);
  await page.getByRole("link", { name: "Skip to catalog" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#catalog$/);
  const motion = page.getByRole("button", { name: "Motion: full" });
  await motion.click();
  await expect(stage).not.toHaveAttribute("data-enhanced");
  expect(await page.locator("[data-reveal]").evaluateAll(cards =>
    cards.every(card => !(card as HTMLElement).style.transform && !(card as HTMLElement).style.opacity))).toBe(true);
  await page.getByRole("button", { name: "Motion: reduced" }).click();
  await expect(stage).toHaveAttribute("data-enhanced", "true");
  await page.setViewportSize({ width: 768, height: 900 });
  await expect(stage).not.toHaveAttribute("data-enhanced");
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(stage).toHaveAttribute("data-enhanced", "true");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(stage).not.toHaveAttribute("data-enhanced");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(stage).toHaveAttribute("data-enhanced", "true");
  for (const _ of [1, 2]) {
    await page.locator("footer").getByRole("link", { name: "Store information" }).click();
    await expect(page.getByRole("heading", { name: "Store information" })).toBeVisible();
    await expect(stage).toHaveCount(0);
    await page.getByRole("link", { name: / home$/ }).click();
    await expect(stage).toHaveAttribute("data-enhanced", "true");
    expect(await stage.count()).toBe(1);
  }
  const mobile = await browser.newContext({ baseURL, reducedMotion: "reduce", hasTouch: true,
    viewport: { width: 320, height: 740 }, isMobile: true });
  try {
    const small = await mobile.newPage();
    await small.goto("/");
    await expect(small.getByRole("heading", { name: "Good things for everyday." })).toBeVisible();
    await expect(small.locator("[data-enhanced]")).toHaveCount(0);
    expect(await small.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await small.getByRole("link", { name: "Explore the collection" }).click();
    await expect(small.getByRole("heading", { name: "Shop the collection" })).toBeVisible();
  } finally { await mobile.close(); }
});

test("responds to mouse direction and restores static motion on touch and reduced motion", async ({ page, browser, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const editorial = page.locator(".shop-editorial");
  await expect(editorial).toHaveAttribute("data-pointer-ready", "true");
  const hero = page.locator(".shop-hero");
  const cta = page.getByRole("link", { name: "Explore the collection", exact: true });
  const face = cta.locator(".shop-cta");
  await cta.hover({ position: { x: 15, y: 12 } });
  await expect(cta).toHaveAttribute("data-pointer-live", "true");
  await expect(face).not.toHaveCSS("translate", "none");
  const readX = () => cta.evaluate(node => Number((node as HTMLElement).style.getPropertyValue("--pointer-x")));
  await expect.poll(readX).toBeLessThan(0);
  const bounds = await cta.boundingBox();
  if (!bounds) throw new Error("Hero CTA unavailable");
  await cta.hover({ position: { x: bounds.width - 15, y: 12 } });
  await expect.poll(readX).toBeGreaterThan(0);
  await expect(hero).toHaveAttribute("data-pointer-live", "true");
  const card = hero.locator(".shop-hero-card-2");
  await card.hover({ position: { x: 75, y: 50 } });
  await expect(card.locator(".shop-polaroid")).not.toHaveCSS("transform", "none");
  await expect(card.locator(".shop-hero-depth")).not.toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
  await page.mouse.move(3, 2);
  await expect(card).not.toHaveAttribute("data-pointer-live");
  await expect(card.locator(".shop-polaroid")).toHaveCSS("transform", "none");
  await expect(face).toHaveCSS("translate", "none");

  const velocity = hero.locator("[data-card-velocity]").last();
  await page.mouse.wheel(0, 290);
  await expect.poll(() => velocity.evaluate(node => {
    const matrix = getComputedStyle(node).transform;
    return matrix === "none" ? 0 : Math.abs(new DOMMatrixReadOnly(matrix).m42);
  })).toBeGreaterThan(.1);
  await expect.poll(() => velocity.evaluate(node => {
    const matrix = getComputedStyle(node).transform;
    return matrix === "none" ? 0 : Math.abs(new DOMMatrixReadOnly(matrix).m42);
  })).toBeLessThan(.1);

  const story = page.locator(".shop-story-media");
  await story.scrollIntoViewIfNeeded();
  await story.hover();
  await expect(story.locator(".shop-cursor-ring")).toHaveCSS("opacity", "0.6");
  await expect(story.locator(".shop-story-photo")).not.toHaveCSS("transform", "none");
  await expect(story).not.toHaveCSS("clip-path", "none");

  const spotlight = page.locator(".shop-stage");
  await spotlight.locator("h2").hover();
  await expect(spotlight).toHaveAttribute("data-pointer-live", "true");
  await expect(spotlight.locator(".shop-spotlight i")).toHaveCSS("opacity", "1");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator("[data-pointer-ready],[data-pointer-live],[data-enhanced]")).toHaveCount(0);
  await expect(story).toHaveCSS("clip-path", "none");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(editorial).toHaveAttribute("data-pointer-ready", "true");
  await page.setViewportSize({ width: 768, height: 900 });
  await expect(page.locator("[data-enhanced]")).toHaveCount(0);
  await page.getByRole("button", { name: "Motion: full" }).click();
  await expect(page.locator("[data-pointer-ready],[data-pointer-live]")).toHaveCount(0);
  await page.getByRole("button", { name: "Motion: reduced" }).click();
  await expect(editorial).toHaveAttribute("data-pointer-ready", "true");
  await page.locator("footer").getByRole("link", { name: "Store information" }).click();
  await expect(page.locator("[data-pointer-ready],[data-pointer-live]")).toHaveCount(0);
  await expect(page.locator(".shop-route-utility")).toHaveCount(1);
  await page.getByRole("link", { name: / home$/ }).click();
  await expect(page.locator(".shop-route-enter")).toHaveCount(1);
  await expect(editorial).toHaveAttribute("data-pointer-ready", "true");

  const touch = await browser.newContext({ baseURL, hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  try {
    const small = await touch.newPage();
    await small.goto("/");
    await expect(small.locator("[data-pointer-ready],[data-enhanced]")).toHaveCount(0);
    await small.getByRole("link", { name: "Explore the collection", exact: true }).tap();
    await expect(small).toHaveURL(/#catalog$/);
    await expect(small.locator("[data-pointer-live]")).toHaveCount(0);
  } finally { await touch.close(); }
});
