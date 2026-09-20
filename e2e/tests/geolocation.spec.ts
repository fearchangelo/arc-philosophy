import { test, expect } from "@playwright/test";
import { loginAsAdmin } from "./helpers.js";

// ChapterDirectory.tsx branches on browser geolocation - granted vs.
// denied/unavailable hit genuinely different code paths (a `near` query
// param that changes the API response shape server-side, adding a
// distanceKm field per chapter). Every other spec runs with geolocation
// denied by Playwright's default, so this is the only coverage of the
// "permission granted" branch.
test.use({
  geolocation: { latitude: 43.6532, longitude: -79.3832 },
  permissions: ["geolocation"],
});

test("chapters directory with geolocation granted and a real position", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/");
  await expect(page).toHaveURL(/\/chapters$/);
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
  const list = page.locator("ul.chapter-list li");
  await expect(list.first()).toBeVisible({ timeout: 10_000 });
});
