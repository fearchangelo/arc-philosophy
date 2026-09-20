import { test, expect } from "@playwright/test";
import { loginAsAdmin } from "./helpers.js";

// Every other spec drives most transitions via page.goto() (a full page
// load) and only one via a single forward click. This one exercises real
// client-side (React Router) navigation back and forth through the top
// nav - the pattern a real user actually uses, and the one gap in
// coverage when a "click Chapters and it crashes" report couldn't be
// reproduced by the rest of the suite.
test("navigating into a chapter and back to Chapters via the top nav does not crash", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/chapters");

  const firstChapterLink = page.locator("ul.chapter-list li a").first();
  await expect(firstChapterLink).toBeVisible({ timeout: 10_000 });
  await firstChapterLink.click();
  await expect(page).toHaveURL(/\/chapters\/[^/]+$/);
  await expect(page.locator("form.chat-form")).toBeVisible();

  // Give the chat page's poll effect, TopicBanner, and MeetingsPanel time
  // to actually start (their fetches are async, not synchronous on mount).
  await page.waitForTimeout(2000);

  await page.locator(".topnav-links").getByRole("link", { name: "Chapters", exact: true }).click();
  await expect(page).toHaveURL(/\/chapters$/);
  await expect(page.getByRole("heading", { name: "Chapters" })).toBeVisible();
  await expect(page.getByText("Something went wrong")).toHaveCount(0);

  // And back in again, immediately - the fastest way to catch a race
  // between the outgoing page's unmount and the incoming page's mount.
  await firstChapterLink.click();
  await expect(page).toHaveURL(/\/chapters\/[^/]+$/);
  await page.locator(".topnav-links").getByRole("link", { name: "Chapters", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Chapters" })).toBeVisible();
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
});
