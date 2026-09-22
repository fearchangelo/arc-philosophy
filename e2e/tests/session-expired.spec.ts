import { test, expect } from "@playwright/test";
import { loginAsAdmin } from "./helpers.js";

const ID_TOKEN_KEY = "philosophy.id_token";
const ACCESS_TOKEN_KEY = "philosophy.access_token";

async function expectSignedOutWithMessage(page: import("@playwright/test").Page) {
  await expect(page).toHaveURL(/\/login\?expired=1$/, { timeout: 10_000 });
  await expect(page.getByText("Your session expired. Please sign in again.")).toBeVisible();
  const remaining = await page.evaluate((key) => window.sessionStorage.getItem(key), ID_TOKEN_KEY);
  // The stale token must actually be cleared, not just ignored - a stray
  // "logged in" sessionStorage value surviving would silently break the
  // next real sign-in attempt on this tab.
  expect(remaining).toBeNull();
}

// api.ts's request() treats any 401 from our own API as "session expired"
// (the JWT authorizer's only failure mode - see auth.ts's
// handleSessionExpired comment). A real expired token still decodes fine
// client-side (only its signature/exp is bad, which the browser never
// checks) and only fails once the API rejects it - reproduced here with a
// structurally valid but unsigned/garbage-signature JWT, not by trashing
// the string outright (see the "corrupted beyond parsing" test below for
// that other case).
test("a structurally valid but rejected (expired/bad-signature) token signs the user out", async ({
  page,
}) => {
  await loginAsAdmin(page);
  await page.goto("/chapters");
  await expect(page.getByRole("heading", { name: "Groups" })).toBeVisible({ timeout: 10_000 });

  await page.evaluate(
    ([idKey, accessKey]) => {
      const header = btoa(JSON.stringify({ alg: "RS256", typ: "JWT" }));
      const payload = btoa(JSON.stringify({ sub: "fake-user", exp: 1 }));
      const fakeToken = `${header}.${payload}.not-a-real-signature`;
      window.sessionStorage.setItem(idKey, fakeToken);
      window.sessionStorage.setItem(accessKey, fakeToken);
    },
    [ID_TOKEN_KEY, ACCESS_TOKEN_KEY],
  );

  // Any authenticated API call now 401s - reloading fires ChapterDirectory's
  // own listChapters() call on mount.
  await page.reload();

  await expectSignedOutWithMessage(page);
});

// Distinct from the above: a token too corrupted to even parse as JSON
// (not just one the API rejects) used to crash the whole app via
// TopNav's synchronous decodeClaims() call, caught by ErrorBoundary
// instead of ever reaching api.ts's 401 handling - decodeClaims now
// treats a decode failure the same as an expired one.
test("a token corrupted beyond parsing signs the user out instead of crashing the app", async ({
  page,
}) => {
  await loginAsAdmin(page);
  await page.goto("/chapters");
  await expect(page.getByRole("heading", { name: "Groups" })).toBeVisible({ timeout: 10_000 });

  await page.evaluate(
    ([idKey, accessKey]) => {
      window.sessionStorage.setItem(idKey, "not-a-jwt-at-all");
      window.sessionStorage.setItem(accessKey, "not-a-jwt-at-all");
    },
    [ID_TOKEN_KEY, ACCESS_TOKEN_KEY],
  );

  await page.reload();

  await expectSignedOutWithMessage(page);
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
});
