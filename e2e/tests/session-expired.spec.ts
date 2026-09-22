import { test, expect } from "@playwright/test";
import { loginAsAdmin } from "./helpers.js";

// api.ts's request() treats any 401 from our own API as "session expired"
// (the JWT authorizer's only failure mode - see auth.ts's
// handleSessionExpired comment) - this reproduces that by corrupting the
// stored token in place, the same shape an expired one takes from the
// app's point of view, rather than actually waiting out a real token's
// TTL.
test("an invalid/expired token signs the user out to /login with a session-expired message", async ({
  page,
}) => {
  await loginAsAdmin(page);
  await page.goto("/chapters");
  await expect(page.getByRole("heading", { name: "Groups" })).toBeVisible({ timeout: 10_000 });

  await page.evaluate(() => {
    window.sessionStorage.setItem("philosophy.id_token", "invalid.invalid.invalid");
    window.sessionStorage.setItem("philosophy.access_token", "invalid.invalid.invalid");
  });

  // Any authenticated API call will now 401 - reloading the current page
  // fires ChapterDirectory's own listChapters() call on mount.
  await page.reload();

  await expect(page).toHaveURL(/\/login\?expired=1$/, { timeout: 10_000 });
  await expect(page.getByText("Your session expired. Please sign in again.")).toBeVisible();

  // The corrupted tokens must actually be gone, not just ignored - a stray
  // "logged in" sessionStorage value surviving would silently break the
  // next real sign-in attempt on this tab.
  const remaining = await page.evaluate(() => window.sessionStorage.getItem("philosophy.id_token"));
  expect(remaining).toBeNull();
});
