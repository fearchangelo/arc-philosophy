import { test, expect } from "@playwright/test";
import { loginAsAdmin } from "./helpers.js";

test.describe("Chapter directory (admin)", () => {
  test.beforeEach(async ({ page }) => {
    await loginAsAdmin(page);
    await page.goto("/chapters");
  });

  test("shows member counts on each chapter row", async ({ page }) => {
    const firstRow = page.getByTestId("all-chapters").locator("li").first();
    await expect(firstRow).toBeVisible({ timeout: 10_000 });
    await expect(firstRow.locator(".distance")).toContainText(/member/);
  });

  test("country filter narrows the list, and city filter cascades from it", async ({ page }) => {
    const countrySelect = page.locator("select").first();
    await expect(countrySelect).toBeVisible();
    await countrySelect.selectOption("Canada");

    const citySelect = page.locator("select").nth(1);
    const cityOptions = await citySelect.locator("option").allTextContents();
    expect(cityOptions).toContain("Toronto");
    expect(cityOptions).not.toContain("Bali");

    // Rows show a flag + name (e.g. "🇨🇦 Vancouver"), not the country name
    // as text - 🇨🇦 is the one country-identifying thing left to assert on.
    const rows = page.getByTestId("all-chapters").locator("li");
    await expect(rows.first()).toBeVisible();
    const count = await rows.count();
    for (let i = 0; i < count; i++) {
      await expect(rows.nth(i)).toContainText("🇨🇦");
    }
  });

  test("a leader sees a Your Groups section above All Groups", async ({ page }) => {
    // e2e-admin was appointed leader of the Vancouver chapter in an
    // earlier test (admin-actions.spec.ts) - real data, not a fixture.
    await expect(page.getByRole("heading", { name: "Your Groups" })).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByRole("heading", { name: "All Groups" })).toBeVisible();
  });
});
