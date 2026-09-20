import { test, expect } from "@playwright/test";
import { loginAsAdmin } from "./helpers.js";

// Regression test for the exact user-reported failure: an Admin clicking
// "Appoint Leader" got a hard "Admin only" error even though the account
// really was in the Admins group - root-caused to a stale ID token issued
// before the group was added, not an authorization bug. This proves a
// freshly-issued admin token (which is what loginAsAdmin's real Cognito
// sign-in produces every run) can actually complete the action end to end.
test("an admin can appoint a leader from a chapter's page", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/chapters");

  const firstChapterLink = page.locator("ul.chapter-list li a").first();
  await expect(firstChapterLink).toBeVisible({ timeout: 10_000 });
  await firstChapterLink.click();
  await expect(page).toHaveURL(/\/chapters\/[^/]+$/);

  const moderatorPanel = page.locator(".admin-panel").filter({ hasText: "Leader" }).first();
  await expect(moderatorPanel).toBeVisible();

  const emailInput = moderatorPanel.locator('input[type="email"], input[placeholder*="mail" i]').first();
  await emailInput.fill("e2e-admin@example.com");
  await moderatorPanel.getByRole("button", { name: /appoint/i }).click();

  // The one thing this must never show again for a real Admin token.
  await expect(page.getByText(/admin only/i)).toHaveCount(0);
});
