import { test, expect } from "@playwright/test";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

for (const [width, height] of [[1024, 650], [1280, 720], [1440, 900], [1920, 1080], [320, 700], [390, 844], [430, 900]]) {
  test(`product sections and overlays remain usable at ${width} × ${height}`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, viewport: { width, height }, hasTouch: width < 700 });
    const page = await context.newPage();
    try {
      await page.goto("/products/fixture-category-item");
      const purchase = page.getByRole("button", { name: "Add to Cart", exact: true });
      const info = page.locator(".shop-product-description");
      const reviews = page.getByRole("heading", { name: /customer reviews/i }).first();
      await expect(purchase).toBeVisible();
      for (const fraction of [0, .3, .65, 1, .65, .3, 0]) {
        const geometry = await page.evaluate(f => {
          window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * f);
          const a = document.querySelector(".shop-product-description")!.getBoundingClientRect();
          const b = document.querySelector(".shop-product-layout main > section")?.getBoundingClientRect();
          return { bottom: a.bottom, nextTop: b?.top, width: document.documentElement.scrollWidth, viewport: innerWidth };
        }, fraction);
        expect(geometry.width).toBeLessThanOrEqual(geometry.viewport);
        if (geometry.nextTop !== undefined) expect(geometry.bottom).toBeLessThanOrEqual(geometry.nextTop + 2);
      }
      await purchase.scrollIntoViewIfNeeded();
      expect(await purchase.evaluate(el => {
        const b = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2));
      })).toBe(true);
      await expect(info).toBeAttached();
      await expect(reviews).toBeAttached();
      const enlarge = page.getByRole("button", { name: /Enlarge image of/ });
      await enlarge.click();
      const viewer = page.getByRole("dialog", { name: /Image viewer/ });
      await expect(viewer).toBeVisible();
      const locked = await page.evaluate(() => scrollY);
      await page.mouse.wheel(0, 900);
      await page.waitForTimeout(150);
      expect(await page.evaluate(() => scrollY)).toBe(locked);
      await viewer.getByRole("button", { name: "Next image" }).click();
      await page.keyboard.press("Escape");
      await expect(viewer).toHaveCount(0);
      expect(await page.evaluate(() => scrollY)).toBe(locked);
      await expect(enlarge).toBeFocused();
      await page.getByRole("button", { name: "Search catalog" }).click();
      await expect(page.getByRole("dialog", { name: "Search catalog" })).toBeVisible();
      const searchY = await page.evaluate(() => scrollY);
      await page.mouse.wheel(0, -900);
      await page.waitForTimeout(150);
      expect(await page.evaluate(() => scrollY)).toBe(searchY);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("button", { name: "Search catalog" })).toBeFocused();
    } finally { await context.close(); }
  });
}

test("showcase bounds, keyboard focus, resize and reduced motion", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const showcase = page.getByRole("region", { name: "Featured objects" });
  await expect(showcase).toHaveAttribute("data-enhanced", "true");
  const cards = showcase.getByRole("link", { name: /Featured product:/ });
  await cards.last().focus();
  await expect.poll(async () => {
    const box = await cards.last().boundingBox();
    return !!box && box.x >= 0 && box.x + box.width <= 1442;
  }).toBe(true);
  await page.setViewportSize({ width: 1280, height: 500 });
  await expect(showcase).not.toHaveAttribute("data-enhanced", "true");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator("[data-pointer-ready]")).toHaveCount(0);
  await expect(cards.last()).toBeAttached();
});

test("gallery pointer, touch and route changes preserve accessible controls", async ({ page, browser, baseURL }) => {
  await page.goto("/products/fixture-category-item");
  const image = page.getByRole("button", { name: /Enlarge image/ });
  await image.hover();
  await expect.poll(() => image.evaluate(el => (el as HTMLElement).style.getPropertyValue("--zoom-x"))).not.toBe("");
  await image.click();
  await expect(page.getByRole("button", { name: "Close image viewer" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("dialog")).toContainText("2 /");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /Shopping cart with/ }).click();
  await expect(page.getByRole("dialog", { name: "Shopping Cart Drawer" })).toBeVisible();
  await page.keyboard.press("Escape");
  const touch = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const mobile = await touch.newPage();
    await mobile.goto("/products/fixture-category-item");
    await mobile.getByRole("button", { name: /Enlarge image/ }).tap();
    await expect(mobile.getByRole("dialog")).toBeVisible();
    await mobile.getByRole("button", { name: "Close image viewer" }).tap();
    await expect(mobile.getByRole("dialog")).toHaveCount(0);
  } finally { await touch.close(); }
});

test("native scrolling, long product content and script-free navigation remain usable", async ({ page, browser, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const showcase = page.getByRole("region", { name: "Featured objects" });
  await expect(showcase).toHaveAttribute("data-enhanced", "true");
  await showcase.scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 4000);
  await page.waitForTimeout(300);
  await page.mouse.wheel(0, -3500);
  await page.waitForTimeout(300);
  await page.getByRole("link", { name: "View details for Fixture Category Item" }).click();
  await page.locator(".shop-product-description").evaluate(el => {
    const paragraph = document.createElement("p");
    paragraph.textContent = "Long synthetic product description. ".repeat(180);
    el.appendChild(paragraph);
  });
  const purchase = page.getByRole("button", { name: "Add to Cart", exact: true });
  await purchase.scrollIntoViewIfNeeded();
  await expect(purchase).toBeInViewport();
  for (let i = 0; i < 2; i++) {
    await page.goto("/");
    await page.goto("/products/fixture-category-item");
  }
  const noScript = await browser.newContext({ baseURL, javaScriptEnabled: false });
  try {
    const plain = await noScript.newPage();
    await plain.goto("/");
    await expect(plain.getByRole("heading", { level: 1 })).toBeVisible();
    await plain.getByRole("link", { name: "View details for Fixture Category Item" }).click();
    await expect(plain.getByRole("button", { name: "Add to Cart", exact: true })).toBeVisible();
  } finally { await noScript.close(); }
});

test("capture optional local visual evidence", async ({ browser, baseURL }) => {
  const directory = process.env.SHOP_VISUAL_EVIDENCE;
  test.skip(!directory, "Set SHOP_VISUAL_EVIDENCE to a private output directory.");
  test.setTimeout(600_000);
  await mkdir(directory!, { recursive: true });
  const routes = {
    home: "/", catalog: "/?q=Fixture#catalog", product: "/products/fixture-category-item",
    wishlist: "/wishlist", checkout: "/checkout", "checkout-success": "/checkout/success", login: "/login", register: "/register",
    account: "/account", addresses: "/account/addresses", security: "/account/security",
    history: "/account/orders", recovery: "/orders/recovery", order: "/orders/private-owner-order",
    forgot: "/forgot-password", reset: "/reset-password", verify: "/verify-email",
    document: "/orders/private-owner-order/documents/fixture", contact: "/contact", faq: "/faq",
    policy: "/policies/privacy", shipping: "/policies/shipping", returns: "/policies/returns", terms: "/policies/terms",
  };
  const measurements: Record<string, unknown> = {};
  for (const [name, viewport] of Object.entries({ desktop: { width: 1440, height: 900 }, mobile: { width: 390, height: 844 } })) {
    const context = await browser.newContext({ baseURL, viewport, hasTouch: name === "mobile" });
    await context.addInitScript(() => {
      new PerformanceObserver(list => {
        const entries = list.getEntries();
        (window as unknown as { shopLcp: number }).shopLcp = entries[entries.length - 1].startTime;
      }).observe({ type: "largest-contentful-paint", buffered: true });
    });
    const page = await context.newPage();
    try {
      for (const [route, url] of Object.entries(routes)) {
        const response = await page.goto(url, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(300);
        await page.screenshot({ path: join(directory!, name + "-" + route + ".png"),
          fullPage: ["home", "catalog", "product", "wishlist"].includes(route), animations: "disabled" });
        if (route === "home" || route === "product") measurements[name + "-" + route] = await page.evaluate(() => {
          const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
          return { status: document.readyState, domContentLoadedMs: Math.round(nav.domContentLoadedEventEnd),
            loadMs: Math.round(nav.loadEventEnd), lcpMs: Math.round((window as unknown as { shopLcp: number }).shopLcp || 0) };
        });
        if (response && response.status() >= 500) throw new Error(route + " returned " + response.status());
      }
    } finally { await context.close(); }
  }
  for (const scenario of ["homepage-scroll", "product-zoom", "modal-lock", "checkout", "route-walkthrough", "mobile-touch"]) {
    const mobile = scenario === "mobile-touch";
    const viewport = mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 };
    const context = await browser.newContext({ baseURL, viewport, hasTouch: mobile,
      recordVideo: { dir: directory!, size: viewport } });
    const page = await context.newPage();
    const video = page.video();
    try {
      await page.goto(scenario === "homepage-scroll" ? "/" : "/products/fixture-category-item");
      await page.waitForTimeout(700);
      if (scenario === "route-walkthrough") {
        for (const url of Object.values(routes)) {
          await page.goto(url, { waitUntil: "domcontentloaded" });
          await page.waitForTimeout(450);
          await page.mouse.wheel(0, 500);
          await page.waitForTimeout(300);
        }
      } else if (mobile) {
        const image = page.getByRole("button", { name: /Enlarge image/ });
        if (await image.count()) {
          await image.tap();
          await page.screenshot({ path: join(directory!, "mobile-image-viewer.png") });
          await page.waitForTimeout(600);
          await page.getByRole("button", { name: "Close image viewer" }).tap();
        } else {
          await page.mouse.wheel(0, 550);
          await page.waitForTimeout(600);
        }
      } else if (scenario === "homepage-scroll") {
        for (let i = 0; i < 25; i++) { await page.mouse.wheel(0, 520); await page.waitForTimeout(180); }
        for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, -700); await page.waitForTimeout(130); }
      } else if (scenario === "product-zoom") {
        const image = page.getByRole("button", { name: /Enlarge image/ });
        if (await image.count()) {
          const box = await image.boundingBox();
          if (box) for (let i = 1; i < 6; i++) { await page.mouse.move(box.x + box.width * i / 6, box.y + box.height / 2); await page.waitForTimeout(160); }
          await image.click();
          await page.screenshot({ path: join(directory!, "desktop-image-viewer.png") });
          if (await page.getByRole("button", { name: "Zoom in" }).count()) await page.getByRole("button", { name: "Zoom in" }).click();
          await page.waitForTimeout(700);
          await page.keyboard.press("Escape");
        }
        await page.mouse.wheel(0, 1800);
        await page.waitForTimeout(600);
      } else if (scenario === "modal-lock") {
        await page.mouse.wheel(0, 900);
        await page.waitForTimeout(400);
        await page.getByRole("button", { name: "Search catalog" }).click();
        await page.screenshot({ path: join(directory!, "desktop-search-overlay.png") });
        await page.mouse.wheel(0, 900);
        await page.waitForTimeout(500);
        await page.keyboard.press("Escape");
      } else {
        await page.getByRole("button", { name: "Add to Cart", exact: true }).click();
        await page.getByRole("link", { name: "Proceed to Checkout" }).click();
        await page.waitForTimeout(800);
        await page.mouse.wheel(0, 500);
        await page.waitForTimeout(500);
      }
    } finally {
      await context.close();
      if (video) await rename(await video.path(), join(directory!, scenario + ".webm"));
    }
  }
  await writeFile(join(directory!, "performance.json"), JSON.stringify(measurements, null, 2));
});

test("cart and search preserve showcase geometry and progress at and below the section", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const showcase = page.getByRole("region", { name: "Featured objects" });
  await expect(showcase).toHaveAttribute("data-enhanced", "true");
  for (const fraction of [.45, 1.3]) {
    await showcase.evaluate((el, f) => {
      const rect = el.getBoundingClientRect();
      window.scrollTo({ top: window.scrollY + rect.top + rect.height * f - 84, behavior: "instant" });
    }, fraction);
    await page.waitForTimeout(700);
    const geometry = () => showcase.evaluate(el => ({
      y: window.scrollY, height: el.getBoundingClientRect().height,
      top: el.getBoundingClientRect().top, enhanced: el.getAttribute("data-enhanced"),
      progress: (el.querySelector("[data-progress]") as HTMLElement).style.getPropertyValue("--progress"),
      transform: (el.querySelector("[data-track]") as HTMLElement).style.transform,
    }));
    const before = await geometry();
    for (const button of [page.getByRole("button", { name: "Search catalog" }), page.getByRole("button", { name: /Shopping cart with/ })]) {
      // Pointer clicks avoid Playwright scrolling the sticky navigation to its
      // document position before clicking an already visible control.
      const box = await button.boundingBox();
      expect(box).not.toBeNull();
      await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.mouse.wheel(0, 900);
      await page.waitForTimeout(200);
      expect(await geometry()).toEqual(before);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page.waitForTimeout(150);
      expect(await geometry()).toEqual(before);
    }
  }
});

test("capture final acceptance evidence", async ({ page }) => {
  const directory = process.env.SHOP_ACCEPTANCE_EVIDENCE;
  test.skip(!directory, "Set SHOP_ACCEPTANCE_EVIDENCE to a private output directory.");
  await mkdir(directory!, { recursive: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/products/fixture-category-item");
  await page.getByRole("button", { name: "Add to Cart", exact: true }).click();
  await page.goto("/checkout");
  await expect(page.getByText("Fixture Category Item").first()).toBeVisible();
  await page.screenshot({ path: join(directory!, "checkout-populated.png"), fullPage: true, animations: "disabled" });
  await page.goto("/login");
  await page.locator('[name="email"]').fill("order-owner@example.test");
  await page.locator('[name="password"]').fill("fixture-owner-browser-password");
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await expect(page).toHaveURL(/\/account$/);
  await page.screenshot({ path: join(directory!, "account-authenticated.png"), fullPage: true, animations: "disabled" });
  await page.goto("/account/orders");
  await expect(page.getByText("#OWNER-ONLY")).toBeVisible();
  await page.screenshot({ path: join(directory!, "orders-authenticated.png"), fullPage: true, animations: "disabled" });
  await page.goto("/orders/private-owner-order");
  await expect(page.getByRole("heading", { name: "Order #OWNER-ONLY" })).toBeVisible();
  await page.screenshot({ path: join(directory!, "order-authenticated.png"), fullPage: true, animations: "disabled" });
});
