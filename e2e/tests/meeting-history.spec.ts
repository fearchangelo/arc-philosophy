import { test, expect } from "@playwright/test";
import { loginAsAdmin } from "./helpers.js";

// Creates its own throwaway meeting (rather than touching the real seeded
// dataset) so the bulk-delete assertion doesn't destroy production-like
// demo data other specs/humans rely on. The topic string is unique per
// run so a filter search for it can never match a leftover row from a
// previous, possibly-failed run.
test("filtering by topic and bulk-deleting a meeting removes exactly that meeting", async ({ page }) => {
  const topic = `e2e-test-topic-${Date.now()}`;
  const today = new Date().toISOString().slice(0, 10);

  await loginAsAdmin(page);
  await page.goto("/chapters");
  const firstChapterLink = page.locator("ul.chapter-list li a").first();
  await expect(firstChapterLink).toBeVisible({ timeout: 10_000 });
  await firstChapterLink.click();

  const oneOffForm = page.locator("form.inline-form").filter({ has: page.locator('input[type="date"]') });
  await oneOffForm.locator('input[type="date"]').fill(today);
  await oneOffForm.locator('input[placeholder="Address"]').fill("123 E2E Test St");
  await oneOffForm.locator('input[placeholder="Topic (optional)"]').fill(topic);
  await oneOffForm.getByRole("button", { name: "Add" }).click();
  await expect(page.getByText(topic)).toBeVisible({ timeout: 10_000 });

  await page.goto("/admin/meeting-history");
  await page.locator('input[placeholder="Filter by topic"]').fill(topic);
  const row = page.locator("tbody tr").filter({ hasText: topic });
  await expect(row).toBeVisible({ timeout: 10_000 });
  await expect(page.locator(".stat .num").first()).toHaveText("1");

  await row.locator('input[type="checkbox"]').check();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: /delete selected/i }).click();

  await expect(page.getByText(topic)).toHaveCount(0, { timeout: 10_000 });
});
