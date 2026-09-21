import { test, expect } from "@playwright/test";
import { loginAsAdmin } from "./helpers.js";

// Regression test for a real bug: every backend admin check was silently
// broken because API Gateway's HTTP API JWT authorizer re-stringifies the
// cognito:groups claim into Go's "[Group1 Group2]" format rather than
// handing the Lambda a real array or a comma-separated string - isAdmin()
// (api/src/lib/authz.ts) never matched it, so every Admin action 403'd for
// every real user regardless of token freshness. This exercises that same
// backend check via the chapter roster's promote-to-Leader action
// (ChapterMembersPanel.tsx -> MemberProfileModal.tsx), which replaced the
// old standalone appoint-by-email form.
test("an admin can promote a member to Leader from the chapter roster", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/chapters");

  const firstChapterLink = page.locator("ul.chapter-list li a").first();
  await expect(firstChapterLink).toBeVisible({ timeout: 10_000 });
  await firstChapterLink.click();
  await expect(page).toHaveURL(/\/chapters\/[^/]+$/);

  const membersPanel = page
    .locator(".admin-panel")
    .filter({ has: page.getByRole("heading", { name: /^Members/ }) });
  await expect(membersPanel).toBeVisible({ timeout: 10_000 });

  const firstMemberCard = membersPanel.locator(".member-card").first();
  await expect(firstMemberCard).toBeVisible();
  const memberName = (await firstMemberCard.locator(".member-name").innerText()).trim();
  await firstMemberCard.click();

  await page.getByRole("button", { name: "Promote to Leader" }).click();

  // The modal closes and the roster refetches - the same name should now
  // show up under Leaders instead of just Members.
  const leadersPanel = page
    .locator(".admin-panel")
    .filter({ has: page.getByRole("heading", { name: /^Leaders/ }) });
  await expect(leadersPanel.getByText(memberName, { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/admin only/i)).toHaveCount(0);

  // Demote back to Member - this test runs against the live seeded
  // chapter, not a fixture, so without this cleanup step every run
  // permanently promotes one more real member to Leader. Left unchecked
  // (as it was for a while), repeated runs during a single session
  // eventually promote the entire roster, leaving zero Members left for a
  // later run to find - exactly the failure this cleanup prevents.
  await leadersPanel.getByText(memberName, { exact: true }).click();
  await page.getByRole("button", { name: "Remove as Leader" }).click();
  const membersPanelAfter = page
    .locator(".admin-panel")
    .filter({ has: page.getByRole("heading", { name: /^Members/ }) });
  await expect(membersPanelAfter.getByText(memberName, { exact: true })).toBeVisible({ timeout: 10_000 });
});
