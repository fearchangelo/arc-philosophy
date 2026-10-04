import { test, expect } from "@playwright/test";

test("a signed-out visitor lands on the email sign-in screen with Google sign-in under it", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login\/email$/);
  await expect(page.getByRole("button", { name: "Sign In", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Terms of Service" })).toBeVisible();
});
