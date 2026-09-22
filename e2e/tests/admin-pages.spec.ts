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

  test("Meetings", async ({ page }) => {
    await page.goto("/admin/meetings");
    await expect(page.getByRole("heading", { name: "Upcoming Meetings" })).toBeVisible();
    await expect(page.getByText(/admin only/i)).toHaveCount(0);
  });

  test("Past Meetings", async ({ page }) => {
    await page.goto("/admin/meetings/past");
    await expect(page.getByRole("heading", { name: "Past Meetings" })).toBeVisible();
    await expect(page.getByText(/admin only/i)).toHaveCount(0);
  });

  test("Users", async ({ page }) => {
    await page.goto("/admin/users");
    await expect(page.getByRole("heading", { name: "Users" })).toBeVisible();
    await expect(page.getByText(/admin only/i)).toHaveCount(0);
    await expect(page.locator("table tbody tr").first()).toBeVisible({ timeout: 10_000 });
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
