import { test, expect } from "@playwright/test";
import { loginAsAdmin } from "./helpers.js";

// Every one of these was reported broken with "Admin only" in the same
// session - all traced to the same root cause (see admin-actions.spec.ts's
// comment). One test per page so a regression on any single admin route
// fails clearly instead of as a single generic "something's broken" case.
test.describe("Admin-only pages load without an Admin-only error", () => {
  test.beforeEach(async ({ page }) => {
    await loginAsAdmin(page);
  });

  test("Analytics", async ({ page }) => {
    await page.goto("/admin/analytics");
    await expect(page.getByRole("heading", { name: "Analytics" })).toBeVisible();
    await expect(page.getByText(/admin only/i)).toHaveCount(0);
    await expect(page.locator(".stats .stat").first()).toBeVisible({ timeout: 10_000 });
  });

  test("Meeting History", async ({ page }) => {
    await page.goto("/admin/meeting-history");
    await expect(page.getByRole("heading", { name: "Meeting History" })).toBeVisible();
    await expect(page.getByText(/admin only/i)).toHaveCount(0);
  });

  test("Weekly Topic (Publish Topic)", async ({ page }) => {
    await page.goto("/admin/weekly-topic");
    await expect(page.getByText(/admin only/i)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /publish/i })).toBeVisible();
  });

  test("New Chapter's Locate button", async ({ page }) => {
    await page.goto("/chapters/new");
    await page.locator("label", { hasText: "City" }).locator("input").fill("Toronto");
    await page.locator("label", { hasText: "Country" }).locator("input").fill("Canada");
    await page.getByRole("button", { name: "Locate" }).click();
    await expect(page.getByText(/admin only/i)).toHaveCount(0);
    await expect(page.getByText(/Located:/i)).toBeVisible({ timeout: 10_000 });
  });
});
