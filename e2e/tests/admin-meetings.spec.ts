import { test, expect } from "@playwright/test";
import { loginAsAdmin } from "./helpers.js";

// Creates its own throwaway meeting (rather than touching the real seeded
// dataset) so the bulk-delete assertion doesn't destroy production-like
// demo data other specs/humans rely on. Both the topic and the date are
// randomized per run: Chromium and WebKit run this same spec concurrently
// against the same seeded account, and a meeting's (chapterId, date) pair
// is its DynamoDB primary key - a shared fixed date would make one of the
// two runs' createManualMeeting calls collide and fail with "already
// exists".
test("filtering by topic and bulk-deleting a meeting removes exactly that meeting", async ({ page }) => {
  const topic = `e2e-test-topic-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const dayOffset = 30 + Math.floor(Math.random() * 3000);
  const date = new Date(Date.now() + dayOffset * 86_400_000).toISOString().slice(0, 10);

  await loginAsAdmin(page);
  await page.goto("/chapters");
  const firstChapterLink = page.getByTestId("all-chapters").locator("li a").first();
  await expect(firstChapterLink).toBeVisible({ timeout: 10_000 });
  await firstChapterLink.click();

  await page.getByRole("link", { name: "+ Create meeting" }).click();
  // NewMeeting.tsx, with this group preselected; One-off is the default tab.
  const oneOffForm = page.locator("form.form-grid").filter({ has: page.locator('input[type="date"]') });
  await oneOffForm.locator('input[type="date"]').fill(date);
  await oneOffForm.locator('input[placeholder="123 Main St, Springfield"]').fill("123 E2E Test St");
  await oneOffForm.locator('input[placeholder="Pick from the catalog or type your own"]').fill(topic);
  await oneOffForm.getByRole("button", { name: "Create meeting" }).click();
  const confirm = page.locator(".modal-card");
  await expect(confirm).toContainText("Meeting created successfully.");
  await confirm.getByRole("button", { name: "OK" }).click();
  // The topic isn't shown inline on the pill/summary line, nor anywhere
  // else on the chapter page's meeting card - only in /admin/meetings.
  // Select this meeting's pill by its date (not its formatted label -
  // that's locale-dependent) to confirm the meeting itself was created.
  await expect(page.locator(`.meeting-pill[data-date="${date}"]`)).toBeVisible({ timeout: 10_000 });

  await page.goto("/admin/meetings");
  // The future date this test uses can fall outside the page's default
  // (next-90-days) range, so an explicit range covering it is required.
  const dateInputs = page.locator('input[type="date"]');
  await dateInputs.nth(0).fill("2020-01-01");
  await dateInputs.nth(1).fill(date);
  await page.getByRole("button", { name: "Filter" }).click();
  await page.locator('input[placeholder="Filter by topic"]').fill(topic);

  const row = page.locator("tbody tr").filter({ hasText: topic });
  await expect(row).toBeVisible({ timeout: 10_000 });
  await expect(page.locator(".stat .num").first()).toHaveText("1");

  await row.locator('input[type="checkbox"]').check();
  await page.getByRole("button", { name: /cancel selected/i }).click();
  await page.locator(".modal-card").getByRole("button", { name: "Cancel Meetings" }).click();

  await expect(page.getByText(topic)).toHaveCount(0, { timeout: 10_000 });
});
