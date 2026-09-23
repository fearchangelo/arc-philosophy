import { test, expect } from "@playwright/test";
import { loginAsAdmin } from "./helpers.js";

// These reproduce, click for click, the exact flow reported broken: sign in
// as an admin, expect a main screen with navigation, click into a chapter,
// and have it actually stay on screen instead of going blank a few seconds
// later (see docs/PLAN.md's chat-polling note - that's the 5s window this
// needs to survive past).
test.describe("Admin navigation", () => {
  test.beforeEach(async ({ page }) => {
    await loginAsAdmin(page);
  });

  test("logging in lands on a main screen with the top nav, an Admin badge, and a sign-out option", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: /^Hello/ })).toBeVisible();

    const nav = page.locator("header.topnav");
    await expect(nav).toBeVisible();
    await expect(nav.locator(".admin-badge")).toHaveText("Admin");
    await expect(nav.getByRole("link", { name: "Groups" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Upcoming Meetings" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Past Meetings" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Topics" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Users" })).toBeVisible();

    await nav.locator(".topnav-avatar-btn").click();
    const dropdown = page.locator(".topnav-dropdown");
    await expect(dropdown.getByRole("link", { name: "Analytics" })).toBeVisible();
    await expect(dropdown.getByRole("button", { name: "Sign out" })).toBeVisible();
  });

  test("clicking Groups shows the group list", async ({ page }) => {
    await page.goto("/chapters");
    await expect(page.getByRole("heading", { name: "Groups" })).toBeVisible();

    const list = page.locator("ul.chapter-list li");
    // Either real seeded chapters, or the app's own explicit empty state -
    // never a silently empty/blank list, which is what "nothing works"
    // looks like from the outside.
    await expect(list.first()).toBeVisible({ timeout: 10_000 });
  });

  test("clicking into a chapter loads its chat page and it stays on screen", async ({ page }) => {
    await page.goto("/chapters");
    const firstChapterLink = page.locator("ul.chapter-list li a").first();
    await expect(firstChapterLink).toBeVisible({ timeout: 10_000 });
    await firstChapterLink.click();

    await expect(page).toHaveURL(/\/chapters\/[^/]+$/);
    const chatForm = page.locator("form.chat-form");
    await expect(chatForm).toBeVisible();
    await expect(page.locator("header.topnav")).toBeVisible();

    // The reported bug: the page would render then go blank a few seconds
    // later. The chat log polls every 5s (ChapterChat.tsx's
    // POLL_INTERVAL_MS) - waiting past two full cycles and re-asserting
    // catches a regression a single immediate check would miss.
    await page.waitForTimeout(11_000);
    await expect(chatForm).toBeVisible();
    await expect(page.locator("header.topnav")).toBeVisible();
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
  });

  test("signing out returns to the login screen", async ({ page }) => {
    await page.goto("/chapters");
    await page.locator(".topnav-avatar-btn").click();
    await page.locator(".topnav-dropdown").getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/, { timeout: 10_000 });
  });

  test("clicking Guide shows the meetup guide", async ({ page }) => {
    await page.goto("/");
    const nav = page.locator("header.topnav");
    await nav.getByRole("link", { name: "Guide" }).click();
    await expect(page).toHaveURL(/\/guide$/);
    await expect(page.getByRole("heading", { name: "Meetup Guide" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "How Today Works" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Discussion Guidelines" })).toBeVisible();
    await expect(
      page.getByRole("link", { name: "practicalphilosophy.club/contribute" })
    ).toBeVisible();
  });
});
