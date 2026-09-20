import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Page } from "@playwright/test";

// Mirrors web/src/lib/auth.ts's ID_TOKEN_KEY/ACCESS_TOKEN_KEY exactly (not
// imported from there directly - that module reads import.meta.env at load
// time via Vite's handling, which doesn't exist outside an actual Vite
// build/dev context, so importing it here would fail). If those constants
// ever change, this needs to change with them.
const ID_TOKEN_KEY = "philosophy.id_token";
const ACCESS_TOKEN_KEY = "philosophy.access_token";

// Seeds the real tokens global-setup.ts obtained from Cognito into
// sessionStorage, exactly reproducing what auth.ts's storeTokens() does
// after a real login - so the app treats this precisely like a signed-in
// browser tab, no mocking of app internals.
//
// Deliberately NOT page.addInitScript(): that re-runs on every subsequent
// navigation in the page, including the redirect chain a real sign-out
// goes through (Cognito's hosted /logout back to /callback) - which would
// silently re-plant a valid token right after the app clears it, making it
// impossible to ever observe a real logout. A plain evaluate() after one
// navigation sets sessionStorage exactly once, the same as a real login
// flow does, and normal same-origin navigation after that carries it
// forward exactly as a real browser would.
export async function loginAsAdmin(page: Page): Promise<void> {
  const raw = await readFile(path.join(import.meta.dirname, "..", ".auth", "admin.json"), "utf-8");
  const { idToken, accessToken } = JSON.parse(raw) as { idToken: string; accessToken: string };
  await page.goto("/login");
  await page.evaluate(
    ([id, access, idKey, accessKey]) => {
      window.sessionStorage.setItem(idKey, id);
      window.sessionStorage.setItem(accessKey, access);
    },
    [idToken, accessToken, ID_TOKEN_KEY, ACCESS_TOKEN_KEY],
  );
}
