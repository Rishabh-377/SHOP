import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { chmodSync, readFileSync, readdirSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Secret, TOTP } from "otpauth";
import { expect, test, type Page } from "@playwright/test";

const sandboxHome = process.env.SHOP_RAZORPAY_E2E_HOME!;
const ledgerPath = join(sandboxHome, "provider-ledger.json");
let server: ChildProcess | undefined;
let project: string;
let ownerSeed: string;
let ownerSession: Awaited<ReturnType<import("@playwright/test").BrowserContext["storageState"]>>;
let ownerLastMfaStep: number;
async function startSandbox(resume?: string) {
  server = spawn(process.execPath, ["tests/fixtures/run-razorpay-browser.cjs", ...(resume ? [resume] : [])],
    { stdio: ["ignore", "ignore", "inherit"] });
  const origin = process.env.SHOP_E2E_ORIGIN!;
  await expect.poll(async () => {
    if (server?.exitCode !== null) throw new Error("Sandbox exited before becoming ready.");
    return fetch(origin, { signal: AbortSignal.timeout(2000) }).then(response => response.status).catch(() => 0);
  }, { timeout: 150_000 }).toBe(200);
  project = readFileSync(join(sandboxHome, "project"), "utf8");
}

async function stopSandbox() {
  const child = server;
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  child.kill("SIGTERM");
  expect(await exited).toEqual([0, null]);
}

test.beforeAll(async () => {
  test.setTimeout(180_000);
  await startSandbox();
});
test.afterAll(stopSandbox);

function database() {
  return new DatabaseSync(join(project, "prisma", "india-demo.db"), { readOnly: true });
}

function code(seed: string, offset = 0) {
  const rounded = Math.floor(Date.now() / 30_000) + offset;
  return new TOTP({ secret: Secret.fromBase32(seed) }).generate({ timestamp: rounded * 30_000 });
}

async function openStaffChallenge(page: Page, staff: { email: string; password: string }) {
  await page.goto("/admin/login");
  await page.getByLabel("Administrator Email").fill(staff.email);
  await page.getByLabel("Password").fill(staff.password);
  await page.getByRole("button", { name: "Sign in to Dashboard" }).click();
  await expect(page).toHaveURL(/\/admin\/login\/verify$/);
}

async function enroll(page: Page, role: "administrator" | "finance") {
  const directory = join(project, "synthetic-accounts", ".local", "share", "shop-demo");
  const roster = role === "administrator" ? "india-demo.json" : "india-demo-staff.json";
  const staff = JSON.parse(readFileSync(join(directory, roster), "utf8"))[role] as { email: string; password: string };
  const activation = readdirSync(directory).find(file => file.startsWith("india-demo-activation-"))!;
  const codes = JSON.parse(readFileSync(join(directory, activation), "utf8"));
  await openStaffChallenge(page, staff);
  await page.getByLabel("Activation code").fill(codes[staff.email]);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const seed = await page.getByTestId("mfa-setup-key").innerText();
  const remaining = 30_000 - Date.now() % 30_000;
  if (remaining < 3_000) await new Promise(resolve => setTimeout(resolve, remaining + 100));
  await page.getByLabel("Authenticator code").fill(code(seed, -1));
  await page.getByRole("button", { name: "Confirm authenticator" }).click();
  await page.getByRole("link", { name: "Continue to merchant dashboard" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  return { ...staff, seed };
}

function expectResumeRefused(path: string, error: RegExp, credentials = process.env.SHOP_RAZORPAY_E2E_CREDENTIALS!) {
  const result = spawnSync(process.execPath, ["tests/fixtures/run-razorpay-browser.cjs", path], {
    timeout: 10_000, encoding: "utf8", env: { ...process.env, SHOP_RAZORPAY_E2E_CREDENTIALS: credentials },
  });
  expect(result.status).toBe(1);
  expect(result.stderr).toMatch(error);
}

function checkResumeProtection(retained: string) {
  const alias = join(sandboxHome, "shop-razorpay-Symlink");
  symlinkSync(retained, alias);
  try { expectResumeRefused(alias, /canonical owner-only/); }
  finally { unlinkSync(alias); }
  const lock = join(retained, ".sandbox.lock");
  writeFileSync(lock, String(process.pid), { mode: 0o600, flag: "wx" });
  try { expectResumeRefused(retained, /already locked/); }
  finally { unlinkSync(lock); }
  const runtime = join(retained, "runtime.json");
  chmodSync(runtime, 0o644);
  try { expectResumeRefused(retained, /mode 0600/); }
  finally { chmodSync(runtime, 0o600); }
  const original = process.env.SHOP_RAZORPAY_E2E_CREDENTIALS!;
  const different = join(sandboxHome, "wrong-account.env");
  writeFileSync(different, readFileSync(original, "utf8").replace("acc_SyntheticBrowserFixture", "acc_DifferentFixture"),
    { mode: 0o600, flag: "wx" });
  expectResumeRefused(retained, /dedicated Razorpay test account/, different);
}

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

test("recovers the original payment after process restart and retains staff MFA", async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const staffContext = await browser.newContext({ baseURL });
  const staffPage = await staffContext.newPage();
  try {
    const owner = await enroll(staffPage, "administrator");
    const submit = await checkout(page);
    const response = page.waitForResponse(result => result.url().endsWith("/api/checkout/razorpay"));
    await submit.click();
    const { reference, providerOrderId } = await (await response).json();
    await page.getByRole("button", { name: "Dismiss synthetic payment" }).click();
    const scope = reference.slice(3);
    const ledger = JSON.parse(readFileSync(ledgerPath, "utf8"));
    ledger.captured[providerOrderId] = true;
    writeFileSync(ledgerPath + ".fixture", JSON.stringify(ledger), { mode: 0o600 });
    renameSync(ledgerPath + ".fixture", ledgerPath);
    await stopSandbox();
    using before = database();
    expect(before.prepare("SELECT status FROM checkout_attempts WHERE id = ?").get(scope)?.status).toBe("OPEN");
    const retained = project;
    checkResumeProtection(retained);
    await startSandbox(retained);
    expect(project).toBe(retained);
    await expect.poll(async () => {
      const status = await page.request.get("/orders/" + reference + "/status");
      return (await status.json()).status;
    }, { timeout: 35_000 }).toBe("PAID");
    using after = database();
    expect(after.prepare("SELECT COUNT(*) AS count FROM orders WHERE order_number = ?").get(reference)?.count).toBe(1);
    expect(after.prepare("SELECT COUNT(*) AS count FROM inventory_movements WHERE reference = ? AND type = 'CAPTURE'").get(scope)?.count).toBe(1);
    expect(JSON.parse(readFileSync(ledgerPath, "utf8")).orderPosts).toBe(ledger.orderPosts);
    await staffPage.goto("/admin/payments");
    await expect(staffPage.getByRole("heading", { name: "Payment operations" })).toBeVisible();
    await staffContext.clearCookies();
    await openStaffChallenge(staffPage, owner);
    await staffPage.getByLabel("Authenticator code").fill(code(owner.seed));
    await staffPage.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(staffPage).toHaveURL(/\/admin$/);
    ownerSeed = owner.seed;
    ownerSession = await staffContext.storageState();
    ownerLastMfaStep = Math.floor(Date.now() / 30_000);
  } finally {
    await staffContext.close();
  }
});

test("settles a Razorpay refund after independent merchant approval with fresh MFA", async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const requesterContext = await browser.newContext({ baseURL });
  const approverContext = await browser.newContext({ baseURL, storageState: ownerSession });
  try {
    const requester = await requesterContext.newPage();
    const approver = await approverContext.newPage();
    await enroll(requester, "finance");
    const directory = join(project, "synthetic-accounts", ".local", "share", "shop-demo");
    const owner = JSON.parse(readFileSync(join(directory, "india-demo.json"), "utf8")).administrator;
    if (!ownerSeed) {
      ownerSeed = (await enroll(approver, "administrator")).seed;
      ownerLastMfaStep = Math.floor(Date.now() / 30_000) - 1;
    }
    const seed = ownerSeed;
    const submit = await checkout(page);
    const response = page.waitForResponse(result => result.url().endsWith("/api/checkout/razorpay"));
    await submit.click();
    const { reference } = await (await response).json();
    await page.getByRole("button", { name: "Capture synthetic payment" }).click();
    await expect(page.getByRole("heading", { name: "Payment confirmed" })).toBeVisible();
    using db = database();
    const id = db.prepare("SELECT id FROM orders WHERE order_number = ?").get(reference)?.id;
    const path = "/admin/refunds?order=" + id;
    await requester.goto(path);
    await requester.getByLabel("Amount in minor units").fill("100");
    await requester.getByLabel("I reviewed the amount and reason").check();
    await requester.getByRole("button", { name: "Record refund request" }).click();
    await expect(requester.getByText("Refund request recorded for approval.")).toBeVisible();
    await expect(requester.getByText("Review approval")).toHaveCount(0);
    await approver.goto(path);
    const approval = approver.getByText("Review approval", { exact: true });
    await approval.click();
    await approver.getByLabel("Your current password").fill(owner.password);
    await approver.getByLabel("Approve this exact amount").check();
    if (Math.floor(Date.now() / 30_000) <= ownerLastMfaStep) {
      await new Promise(resolve => setTimeout(resolve, 30_000 - Date.now() % 30_000 + 200));
    }
    await approver.getByLabel("Authenticator code").fill(code(seed));
    await approver.getByRole("button", { name: "Approve sandbox refund" }).click();
    await expect(approver.getByText(reference + " · 100 INR minor units · succeeded")).toBeVisible();
    await expect(approver.getByRole("row").filter({ hasText: "INR" }).getByRole("cell").nth(2)).toHaveText("100");
    const row = db.prepare("SELECT status, requested_by, approved_by, provider_refund_id FROM refunds WHERE order_id = ?").get(id!);
    expect(row?.status).toBe("SUCCEEDED");
    expect(row?.requested_by).not.toBe(row?.approved_by);
    expect(row?.provider_refund_id).toMatch(/^rfnd_/);
  } finally {
    await requesterContext.close();
    await approverContext.close();
  }
});
