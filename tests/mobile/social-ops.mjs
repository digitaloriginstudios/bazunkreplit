import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = new URL(process.env.BASE_URL || "http://127.0.0.1:4179").origin;
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ["--no-sandbox"],
});
const legal = "/legal/social-copyright";
const ops = "/admin/social-ops";
try {
  for (const viewport of [
    { width: 360, height: 800 },
    { width: 1440, height: 960 },
  ]) {
    const context = await browser.newContext({
      viewport,
      serviceWorkers: "block",
    });
    let rolloutFlags = [
      { key: "social", label: "Bazunk Social", enabled: false },
      { key: "social_feed", label: "Social feed and posts", enabled: false },
    ];
    let staleBatch = true;
    let received = 0,
      resolved = false;
    await context.addInitScript(() =>
      localStorage.setItem("sbd_admin_token", "fixture-admin"),
    );
    await context.route("**/*", async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (url.pathname === "/api" + legal && request.method() === "POST") {
        received++;
        assert.equal(request.postDataJSON().confirmed, true);
        if (received === 1)
          return route.fulfill({
            status: 429,
            json: { error: "Too many reports. Try again in an hour." },
          });
        return route.fulfill({
          status: 201,
          json: { reference: "f72baf5a-5811-47b3-9c42-d39f1279e188" },
        });
      }
      if (url.pathname === "/api/settings/public")
        return route.fulfill({
          json: {
            feature_social: "true",
            feature_social_profiles: "true",
            feature_social_shorts: "false",
            feature_social_discovery: "true",
            feature_social_collections: "true",
          },
        });
      if (url.pathname === "/api" + ops + "/listing-generator") {
        assert.equal(request.headers().authorization, "Bearer fixture-admin");
        if (request.method() === "GET") {
          return route.fulfill({
            json: {
              drafts: [[1, "Lamp"], [2, "Table"]].map(([id, title]) => ({
                id,
                body: `Spotlight on Bazunk: ${title}`,
                product: { id, title, price: "25.00", currency: "GBP", image: null },
              })),
            },
          });
        }
        assert.deepEqual(request.postDataJSON(), {
          username: "bazunk",
          drafts: [{ id: 1, body: "A warm reading lamp" }],
        });
        return route.fulfill({ json: { published: [1], skipped: 0 } });
      }
      if (url.pathname === "/api/admin/social-rollout") {
        if (request.method() === "GET")
          return route.fulfill({ json: { environment: "staging", readOnly: false, flags: rolloutFlags } });
        const { key, enabled, expected, environment } = request.postDataJSON();
        const selected = rolloutFlags.filter((flag) => key === "all" || flag.key === key);
        assert.equal(environment, "staging");
        assert.deepEqual(expected, Object.fromEntries(selected.map((flag) => [flag.key, flag.enabled])));
        if (key === "all" && staleBatch) {
          staleBatch = false;
          return route.fulfill({ status: 409, json: { flags: rolloutFlags, error: "Reloaded Social switch states." } });
        }
        rolloutFlags = rolloutFlags.map((flag) => selected.includes(flag) ? { ...flag, enabled } : flag);
        return route.fulfill({ json: { flags: rolloutFlags } });
      }
      if (url.pathname.startsWith("/api" + ops)) {
        assert.equal(request.headers().authorization, "Bearer fixture-admin");
        if (
          url.pathname.endsWith("/profiles/1") &&
          request.method() === "PATCH"
        ) {
          assert.equal(request.postDataJSON().note, "Reviewed test case.");
          resolved = true;
          return route.fulfill({ status: 204 });
        }
        if (url.pathname.endsWith("/profiles"))
          return route.fulfill({
            json: {
              cases: resolved
                ? []
                : [
                    {
                      id: "1",
                      username: "reported",
                      reason: "spam",
                      createdAt: "2026-11-28T00:00:00Z",
                    },
                  ],
              next: null,
            },
          });
        if (url.pathname.endsWith("/content"))
          return route.fulfill({
            json: {
              items: [
                {
                  id: "42",
                  title: "A product tip",
                  status: "published",
                  createdAt: "2026-11-28T00:00:00Z",
                  username: "creator",
                },
              ],
              next: null,
            },
          });
        if (url.pathname.endsWith("/media"))
          return route.fulfill({
            json: {
              observedAt: "2026-11-28T00:00:00Z",
              from: "2026-11-22",
              to: "2026-11-29",
              configured: true,
              analyticsConfigured: true,
              storage: null,
              deliveryMinutes: 0,
            },
          });
        return route.fulfill({
          json: {
            counts: {
              profileReports: 1,
              videoReports: 0,
              videoReviews: 0,
              copyrightCases: 0,
              pendingUploads: 0,
              staleUploads: 0,
              weeklyPlays: 0,
              activePlacements: 0,
            },
            flags: [{ key: "social", label: "Bazunk Social", enabled: false }],
          },
        });
      }
      if (url.pathname.startsWith("/api/")) return route.fulfill({ json: {} });
      if (url.origin === origin) return route.continue();
      return route.abort();
    });
    const page = await context.newPage();
    await page.goto(origin + legal, { waitUntil: "domcontentloaded" });
    await page
      .getByRole("heading", { name: "Report a copyright concern", exact: true })
      .waitFor();
    const essential = page.getByRole("button", {
      name: /reject optional|reject all|essential only/i,
    });
    if (await essential.isVisible()) await essential.click();
    await page.getByLabel("Name or organisation").fill("Example Owner");
    await page.getByLabel("Contact email").fill("owner@example.invalid");
    await page
      .getByLabel("Bazunk Social content link")
      .fill("https://www.bazunk.com/social?post=42");
    await page
      .getByLabel("Copyrighted work and how it was used")
      .fill("An original drawing published in our catalogue.");
    await page.getByRole("checkbox", { name: /I own the rights/ }).check();
    await page.getByRole("button", { name: "Send copyright report" }).click();
    await page
      .getByRole("alert")
      .getByText("Too many reports. Try again in an hour.")
      .waitFor();
    assert.equal(
      await page.getByLabel("Contact email").inputValue(),
      "owner@example.invalid",
    );
    await page.getByRole("button", { name: "Send copyright report" }).click();
    await page.getByRole("heading", { name: "Report received" }).waitFor();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      true,
    );
    await page.goto(origin + ops, { waitUntil: "domcontentloaded" });
    await page
      .getByRole("heading", { name: "Bazunk Social operations", exact: true })
      .waitFor();
    const social = page.getByRole("switch", { name: "Bazunk Social", exact: true });
    const feed = page.getByRole("switch", { name: "Social feed and posts" });
    await social.focus();
    await social.press("Space");
    await page.getByText("Bazunk Social turned on in staging.").waitFor();
    assert.equal(await social.getAttribute("aria-checked"), "true");
    assert.equal(await feed.getAttribute("aria-checked"), "false");
    await page.getByRole("button", { name: "Turn all on" }).click();
    await page.getByRole("alert").getByText("Reloaded Social switch states.").waitFor();
    await page.getByRole("button", { name: "Turn all on" }).click();
    await page.getByText("All Social features turned on in staging.").waitFor();
    assert.equal(await feed.getAttribute("aria-checked"), "true");
    await page.getByRole("button", { name: "Turn all off" }).click();
    await page.getByText("All Social features turned off in staging.").waitFor();
    assert.equal(await social.getAttribute("aria-checked"), "false");
    assert.equal(await feed.getAttribute("aria-checked"), "false");
    await page
      .getByRole("navigation", { name: "Social operations sections" })
      .getByRole("link", { name: "Content", exact: true })
      .click();
    await page.getByText("A product tip").waitFor();
    await page.getByRole("link", { name: "Listing generator", exact: true }).click();
    await page.getByRole("button", { name: "Generate previews" }).click();
    await page.getByLabel("Bazunk publishing profile").fill("@bazunk");
    await page.getByLabel("Caption for Lamp").fill("A warm reading lamp");
    await page.getByLabel("Include Table").uncheck();
    await page.getByRole("button", { name: "Publish selected (1)" }).click();
    await page.getByRole("status").getByText("Published 1 to the Social feed.").waitFor();
    const adminNav = page.getByRole("navigation", { name: "Bazunk admin navigation" });
    const menu = page.getByRole("button", { name: "Open admin menu" });
    if (viewport.width < 1024) await menu.click();
    const submenu = adminNav.getByRole("button", { name: "Toggle Bazunk Social submenu" });
    assert.equal(await submenu.getAttribute("aria-expanded"), "true");
    await submenu.click();
    assert.equal(await submenu.getAttribute("aria-expanded"), "false");
    await submenu.click();
    const polls = adminNav.getByRole("button", { name: "Polls", exact: true });
    await polls.click();
    await page.waitForURL("**/admin/social-ops?panel=content&kind=polls");
    assert.equal(await page.getByLabel("Content type").inputValue(), "polls");
    await page.reload({ waitUntil: "domcontentloaded" });
    assert.equal(await page.getByLabel("Content type").inputValue(), "polls");
    if (viewport.width < 1024) await menu.click();
    assert.equal(await polls.getAttribute("aria-current"), "page");
    await adminNav.getByRole("button", { name: "Profile reports", exact: true }).click();
    await page.waitForURL("**/admin/social-ops?panel=profiles");
    await page.getByLabel("Review note").fill("Reviewed test case.");
    await page.getByRole("button", { name: "Record review" }).click();
    await page.getByText("No open profile reports on this page.").waitFor();
    await page
      .getByRole("link", { name: "Stream usage", exact: true })
      .click();
    await page.getByText("0 minutes delivered", { exact: true }).waitFor();
    await page.getByText("Unavailable", { exact: true }).waitFor();
    const operationPanel = page
      .getByRole("heading", { name: "Bazunk Social operations", exact: true })
      .locator("..");
    assert.equal(
      await operationPanel.evaluate(
        (node) => node.scrollWidth <= node.clientWidth + 1,
      ),
      true,
    );
    await page.goto(origin + "/social", { waitUntil: "domcontentloaded" });
    await page.getByRole("link", { name: "Sign in to join Social" }).waitFor();
    const storefrontHeader = page.locator("nav.bz-mockup-header");
    if (viewport.width >= 1280) {
      const social = storefrontHeader.getByTestId("link-top-social");
      await social.waitFor();
      assert.equal(await social.evaluate((link) => link.previousElementSibling?.textContent?.trim()), "Eco");
    }

    assert.equal(await page.getByRole("link", { name: "Add captions", exact: true }).count(), 0);
    const nav = page.getByRole("navigation", {
      name: "Bazunk Social navigation",
    });
    await nav.getByRole("link", { name: "Feed" }).waitFor();
    assert.equal(
      await nav
        .getByRole("link", { name: "Feed" })
        .getAttribute("aria-current"),
      "page",
    );
    assert.equal(await nav.getByRole("link", { name: "Shorts" }).count(), 0);
    await nav.getByRole("link", { name: "Discover" }).click();
    await nav.locator('a[aria-current="page"]').filter({ hasText: "Discover" }).waitFor();
    assert.equal(
      await nav
        .getByRole("link", { name: "Discover" })
        .getAttribute("aria-current"),
      "page",
    );
    assert.equal(await nav.evaluate((node) => getComputedStyle(node).position), "static");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
    if (viewport.width < 768) {
      const footer = page.getByTestId("mobile-shop-nav");
      await footer.getByRole("button", { name: "More", exact: true }).click();
      const more = page.getByRole("dialog", { name: "More on Bazunk" });
      await more.getByRole("link", { name: /Social/ }).waitFor();
      await more.evaluate(panel => Promise.all(panel.getAnimations().map(animation => animation.finished)));
      const bounds = await more.boundingBox();
      assert.ok(bounds && Math.abs(bounds.width + bounds.x - viewport.width) < 2);
      await page.keyboard.press("Escape");
      await more.waitFor({ state: "hidden" });
    }
    console.log(
      `Social copyright and admin smoke passed at ${viewport.width}x${viewport.height}.`,
    );
    await context.close();
  }
} finally {
  await browser.close();
}
