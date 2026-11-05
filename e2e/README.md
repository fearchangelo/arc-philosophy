# e2e

Real browser tests (Playwright) against the actual deployed app - real
CloudFront/S3, real API Gateway + Lambda, real DynamoDB, real Cognito. Not
mocks, and not a local dev server: this exists specifically because the
unit test suites (`api/`, mocked at the SDK-client level) have repeatedly
passed while the deployed app was actually broken (a DynamoDB expression
the real service rejects, a missing script tag, a stale-cache deploy). Those
classes of bug only show up by actually loading pages in a browser.

## One-time setup

1. Deploy the stack at least once (`cd infra && npx cdk deploy ...`) so the
   `TestClientId` output exists.
2. Seed the test admin account (creates the Cognito user, adds it to
   `Admins`, and stores its password in Secrets Manager - never printed):
   ```
   USER_POOL_ID=<UserPoolId output> npm run seed --workspace e2e
   ```
3. Install Playwright's browser binary (one-time, downloads Chromium):
   ```
   npx playwright install chromium --with-deps
   ```

## Running

```
E2E_TEST_CLIENT_ID=<TestClientId output> npm run test:e2e
```

`E2E_BASE_URL` overrides the target site (defaults to the live
app.practicalphilosophy.club in `playwright.config.ts`). AWS credentials must be
available in the environment (same ones used for `cdk deploy`) - both the
seed script and `global-setup.ts` call Cognito/Secrets Manager directly.

## How auth works without automating Google's login screen

Google's OAuth consent screen is designed to resist headless-browser
automation, and CUSTOM_AUTH (phone/OTP) needs a real SMS. Instead,
`infra/lib/constructs/auth.ts` defines a second Cognito app client
(`TestClient`) that supports `USER_PASSWORD_AUTH` directly - accepted by
the same API Gateway JWT authorizer as the real Google-issued tokens (see
`infra/lib/constructs/api.ts`), but with no OAuth/Hosted-UI configuration
of its own, so it can't be used to widen the real login surface.

`global-setup.ts` runs once before the suite, calls Cognito directly to get
a real ID token for the seeded test admin, and saves it to `.auth/admin.json`
(gitignored). Each test that needs to be signed in calls
`loginAsAdmin(page)` (`tests/helpers.ts`), which seeds that token into
`localStorage` before the page loads - exactly what `web/src/lib/auth.ts`'s
`storeTokens()` does after a real login. From the app's point of view this
is indistinguishable from a real signed-in browser tab.
