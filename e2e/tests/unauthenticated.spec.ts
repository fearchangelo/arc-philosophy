import { test, expect } from "@playwright/test";

test("a signed-out visitor is sent to the login screen with both sign-in options", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in with phone number" })).toBeVisible();
});
