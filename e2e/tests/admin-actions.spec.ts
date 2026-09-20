import { test, expect } from "@playwright/test";
import { loginAsAdmin } from "./helpers.js";

// Regression test for a real bug: every backend admin check was silently
// broken because API Gateway's HTTP API JWT authorizer re-stringifies the
// cognito:groups claim into Go's "[Group1 Group2]" format rather than
// handing the Lambda a real array or a comma-separated string - isAdmin()
// (api/src/lib/authz.ts) never matched it, so every Admin action 403'd for
// every real user regardless of token freshness. This asserts the actual
// success message appears (not just "no error text visible yet", which
// passes falsely if checked before the async request resolves).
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

  await expect(moderatorPanel.getByText(/is now a Leader of this chapter/i)).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByText(/admin only/i)).toHaveCount(0);
});
