import { defineConfig, devices } from "@playwright/test";

// Runs against the real deployed site (CloudFront + API Gateway + Cognito +
// DynamoDB) with a real seeded test account, not a local dev server or
// mocked backend - see README.md for why. Override E2E_BASE_URL to point
// at a different deployment (e.g. a preview stack, or the distribution's
// own *.cloudfront.net address) if one ever exists.
const baseURL = process.env.E2E_BASE_URL ?? "https://app.practicalphilosophy.club";

export default defineConfig({
  testDir: "./tests",
  fullyParallel: false, // shares one seeded account across specs; avoid concurrent state changes
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  globalSetup: "./global-setup.ts",
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
    // Real Safari/WebKit engine, not just Chrome - a production crash was
    // reported that only reproduced in Safari (the "undefined is not an
    // object (evaluating 'x.y')" message is WebKit's error phrasing, unlike
    // Chrome's "Cannot read properties of undefined"), so Chromium alone
    // isn't sufficient coverage for this app's real user base.
    {
      name: "webkit",
      use: { ...devices["Desktop Safari"] },
    },
  ],
});
