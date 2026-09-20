import { defineConfig, devices } from "@playwright/test";

// Runs against the real deployed site (CloudFront + API Gateway + Cognito +
// DynamoDB) with a real seeded test account, not a local dev server or
// mocked backend - see README.md for why. Override E2E_BASE_URL to point
// at a different deployment (e.g. a preview stack) if one ever exists.
const baseURL = process.env.E2E_BASE_URL ?? "https://d111111abcdef8.cloudfront.net";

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
  ],
});
