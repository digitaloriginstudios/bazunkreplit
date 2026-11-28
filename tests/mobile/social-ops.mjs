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
            feature_social_shorts: "false",
            feature_social_discovery: "true",
            feature_social_collections: "true",
          },
        });
      if (url.pathname === "/api/admin/feature-toggles/meta")
        return route.fulfill({
          json: { environment: "staging", readOnly: false },
        });
      if (url.pathname === "/api/admin/feature-flags/social") {
        assert.deepEqual(request.postDataJSON(), {
          environment: "staging",
          expectedEnabled: false,
          enabled: true,
          reason: "Enable the staged feature.",
        });
        return route.fulfill({ json: { enabled: true } });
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
    await page.getByRole("button", { name: "Turn Bazunk Social on" }).click();
    await page
      .getByRole("textbox", { name: "Reason" })
      .fill("Enable the staged feature.");
    await page.getByRole("button", { name: "Confirm change" }).click();
    await page.getByText("Bazunk Social turned on in staging.").waitFor();
    await page
      .getByRole("navigation", { name: "Social operations sections" })
      .getByRole("button", { name: "Content", exact: true })
      .click();
    await page.getByText("A product tip").waitFor();
    await page
      .getByRole("button", { name: "Profile reports", exact: true })
      .click();
    await page.getByLabel("Review note").fill("Reviewed test case.");
    await page.getByRole("button", { name: "Record review" }).click();
    await page.getByText("No open profile reports on this page.").waitFor();
    await page
      .getByRole("button", { name: "Stream usage", exact: true })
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
    assert.equal(
      await nav
        .getByRole("link", { name: "Discover" })
        .getAttribute("aria-current"),
      "page",
    );
    assert.equal(
      await nav.evaluate((node) => node.scrollWidth <= node.clientWidth + 1),
      true,
    );
    console.log(
      `Social copyright and admin smoke passed at ${viewport.width}x${viewport.height}.`,
    );
    await context.close();
  }
} finally {
  await browser.close();
}
