import { test, expect } from "@playwright/test";
import { loginAsAdmin } from "./helpers.js";

// This chapter has a real chat message predating the senderName field
// (added after chat first launched - see ChapterChat.tsx's comment).
// Rendering it used to throw "undefined is not an object (evaluating
// 'x.length')" inside avatarColor()/charAt() with no per-message error
// isolation, which crashed the ENTIRE page (caught only by the top-level
// ErrorBoundary) - this is the exact bug a user reported from production.
// Hardcoding this chapter id (rather than searching for "some chapter with
// an old message") is deliberate: it's the actual data that broke, so this
// is the actual regression to guard against.
const CHAPTER_WITH_LEGACY_MESSAGE = "6fdd0879-6a3d-403c-9605-9240db294efc";

test("a chapter with a pre-senderName legacy chat message renders without crashing", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto(`/chapters/${CHAPTER_WITH_LEGACY_MESSAGE}`);

  await expect(page.locator("form.chat-form")).toBeVisible();
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
  // The legacy message must still actually be visible, not just "didn't
  // crash" - a silently dropped message would be its own regression.
  await expect(page.locator(".chat-message").filter({ hasText: "Hello" }).first()).toBeVisible({
    timeout: 10_000,
  });
});
