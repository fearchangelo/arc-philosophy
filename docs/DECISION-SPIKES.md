# Decision spikes

Tech debt and improvements that each need a decision before anyone
builds them - found in the 2026-11-04 repo-wide review. Everything that
needed no decision was fixed in that review (request-body 400s, enum
validation, dependency patches, React hook lint rules, stale docs and
URL fallbacks). The items marked **Done** below were decided and built
on 2026-11-05; the rest are still open. See [`BACKLOG.md`](BACKLOG.md)
for product ideas and [`PLAN.md`](PLAN.md) -> Open Questions for the
product-level ones.

Effort: **S** under a day, **M** a few days, **L** a week or more.

## Delivery and safety

### 1. No CI - checks only run on a laptop (S)

`npm run typecheck`, `npx eslint .` and `npm test` are run by hand before
each push (CLAUDE.local.md). Nothing stops a push that skips them, and the
Playwright suite (`e2e/`) runs only when someone remembers to.

- **Decide:** GitHub Actions on push to `main` running the three checks
  (free for a public/small repo), and whether `e2e/` runs there too (needs
  AWS credentials via OIDC and the seeded test admin).
- **Recommendation:** add the three checks now; keep e2e manual until the
  OIDC role exists.

### 2. Major dependency upgrades with open advisories - **Done** (M)

**Done:** React 19, react-router 7, Vite 8, vitest 5, esbuild 0.28; `npm audit` is clean.

`npm audit` still lists: vitest 3 (two critical advisories in its mock
server, dev-only), vite 5 / esbuild 0.24 (dev-server advisories,
dev-only), react-router 6 (open-redirect via backslash in `<Link>` and
`useNavigate`, runtime), and typescript-eslint's minimatch. React 18 → 19
is also pending. All are majors; `npm audit fix --force` would do them
blind.

- **Decide:** upgrade in one pass or one package at a time; whether
  React 19 comes along with react-router 7 (its data APIs change) or
  stays on 18.
- **Recommendation:** react-router 7 first (the only runtime advisory;
  the app uses `BrowserRouter` + `useNavigate`, which survive the upgrade
  mostly unchanged), then vitest 5 / vite 8 together, React 19 last.

### 3. API CORS is `*` - **Can't be done as planned** (S to keep, M to change approach)

**Tried 2026-11-05 and rolled back:** API Gateway refuses `capacitor://localhost` (the iOS app's origin) as a CORS origin, so an allow-list can't include the iOS app. The obvious fix - `iosScheme: "https"` in `mobile/capacitor.config.ts` - does not exist: WKWebView won't let a custom scheme handler take over `http`/`https` (Capacitor's config docs say so, and `CAPInstanceDescriptor.normalize()` silently resets such a value to `capacitor`). The iOS app's origin is therefore permanently one API Gateway can't list. What's left:

1. Keep `*` (recommended). Bearer tokens in storage, no cookies, so no other site can make a browser call this API with a user's credentials; the only thing an allow-list would stop is other sites' JavaScript calling the public routes, which they can do server-side anyway. Near-zero security value for either of the costs below.
2. Serve CORS from the Lambda: drop `corsPreflight`, add an unauthenticated `OPTIONS /{proxy+}` route and emit the headers (allow-list incl. `capacitor://localhost`) from `handler.ts`. Cost: a 401 from the JWT authorizer never reaches the Lambda, so it carries no CORS headers and the browser sees an opaque network error instead of a 401 (breaks `web/src/lib/api.ts`'s refresh-and-retry / sign-out path in that case); every uncached preflight becomes a Lambda invocation.
3. Make the apps bypass CORS: `CapacitorHttp: { enabled: true }` routes the WebView's `fetch` through native code (no Origin header, no CORS). Cost: known rough edges with binary bodies (the direct-to-S3 photo PUT in `uploadPhoto`), platform detection moves to a client header, and iOS builds older than that change break outright once the allow-list ships.

`infra/lib/constructs/api.ts` allows every origin; the media bucket's
PUT CORS does too. Bearer tokens (not cookies) keep this from being a
CSRF hole, but any site can call the public routes from a browser.

- **Decide:** close as "keep `*` on purpose", or pick option 2 or 3 above.
- **Recommendation:** keep `*`; the comment in `infra/lib/constructs/api.ts`
  explains why so nobody "fixes" it again.

### 4. No security headers on the site - **Done** (S)

**Done:** HSTS, nosniff, DENY framing, referrer policy and an enforced CSP on CloudFront (`web-frontend.ts`; inline-script hashes are computed from the built index.html at synth).

The CloudFront distribution has no response headers policy: no HSTS, no
CSP, no `X-Frame-Options`. Tokens live in `localStorage` (a documented
choice in `web/src/lib/auth.ts`), so XSS is the one thing that would
expose a session - a CSP is the mitigation that pairs with that choice.

- **Decide:** a CSP allow-list (self, the API, Cognito, the media
  CloudFront domain, Google Fonts) and whether to start report-only.
- **Recommendation:** HSTS + frame-ancestors now (no risk), CSP
  report-only for a week, then enforce.

### 5. Observability is `console.error` plus a budget email - **Done** (M)

**Done:** an SNS topic emails on API 5xx and every Lambda's errors (`constructs/alerts.ts`); logs expire after 90 days. The email subscription must be confirmed once.

No CloudWatch alarms (Lambda errors, API 5xx, p99 latency), no log
retention set (logs are kept forever), no request id in error logs, no
structured logging. A broken deploy is noticed by a user.

- **Decide:** alarm thresholds and where they page (the existing budget
  email, or SNS to a phone); log retention (30/90 days).
- **Recommendation:** three alarms (API 5xx > 0 in 5 min, handler
  errors, reminder-job errors) to the budget email, 90-day retention.
  Keep logs unstructured until something needs querying.

## API

### 6. One 2,700-line handler and a 5,200-line test file - **Done** (M)

**Done:** eight route modules under `api/src/http/routes/` with their own test files; one Lambda, duplicate keys refused at load.

`api/src/http/handler.ts` is a single `switch` over ~90 routes;
`handler.test.ts` mocks 23 modules. Every change touches the same two
files, and a 264 kB bundle cold-starts for a `GET /feature-flags`.

- **Decide:** split by domain (chapters, meetings, inbox, admin, me,
  topics) into modules that export `{ routeKey: fn }` maps the handler
  merges, keeping one Lambda - or go further to one Lambda per domain
  (more cold starts, finer IAM).
- **Recommendation:** split the file, keep the one Lambda. Mechanical,
  no behavior change, tests move with their routes.

### 7. Request validation is 64 `as` casts - **Done** (M)

**Done:** every body-reading route parses with a zod schema (`routes/validate.ts`); `GET /admin/meetings` validates its dates.

Bodies are read as `b.name as string`; a number where a string is
expected is written straight to DynamoDB (`PUT /chapters/{id}` and
`/me/profile` take any string for `email`, `donationUrl`, `timezone`).
`GET /admin/meetings` takes any `from`/`to`.

- **Decide:** a schema library (zod is the usual pick, ~13 kB) or
  hand-written guards per route; how strict to be about unknown fields.
- **Recommendation:** zod, introduced route by route alongside spike 6;
  start with the writes a Member can make (profile, messages, RSVP).

### 8. N+1 DynamoDB reads on the hot paths - **Done** (M)

**Done:** `listMeetingSiblingsInRange` (one sort-key range Query) + `meetings/siblings.ts` serve the meetings list, past meetings and pending reviews. `/admin/users/{sub}` is unchanged (Admin-only, rare).

`GET /chapters/{id}/meetings` does ~5 reads per meeting (RSVP, decline,
count, state, topic); `/me/pending-reviews` does 3 per past meeting per
group; `/admin/users/{sub}` reads every meeting of every group the user
is in. Fine at today's scale (the comments say so), and the Admin
meetings route already hit the 10 s timeout once before it was batched.

- **Decide:** which routes get a batched/collection read (one Query per
  meeting partition instead of per-member Gets), and whether a
  `RSVPS_BY_USER` GSI is worth adding so "my RSVPs across groups" is
  one query.
- **Recommendation:** measure first (one week of X-Ray or the Lambda
  duration metric per route), then batch the two member-facing routes.

### 9. GDPR export/delete is a full-table Scan (S to decide, M to build)

`privacy/personal-data.ts` scans the whole table with a 20-clause filter.
Documented as fine "well under a megabyte today"; at some size it
exceeds the 29 s Lambda limit and a delete half-completes.

- **Decide:** the table size at which this moves to an async job
  (Step Functions or a queue) or a per-user index, and who watches that
  number.
- **Recommendation:** add the table's `ItemCount`/size to the monthly
  check (spike 5's dashboard); revisit at 100 MB.

### 10. Anonymous rate limiting writes to DynamoDB per request (S)

Every signed-out request to a public route costs one Query plus one Put
(`auth/rate-limit.ts`), i.e. the rate limiter is also the most expensive
thing an anonymous caller can trigger.

- **Decide:** keep it (simple, works), move to API Gateway throttling
  (per-route burst/rate limits, free, but per-API not per-IP), or AWS
  WAF (per-IP, ~$6/month).
- **Recommendation:** add API Gateway stage throttling as a ceiling and
  keep the DynamoDB limiter for per-IP fairness.

### 11. Phone sign-in: keep, finish or remove (S)

Built, tested, and switched off by a kill switch in two places. Carries
three Lambda triggers, an SNS policy and a public endpoint. PLAN.md
lists the product question (which countries, SNS spend cap); this is the
engineering one.

- **Decide:** turn it on for a country allow-list with an SNS spend
  limit, or delete the code paths and the Cognito triggers.
- **Recommendation:** decide by end of 2026 Q4; carrying dead auth
  surface indefinitely is the worst option.

## Web

### 12. 14 `exhaustive-deps` warnings - **Done** (S)

**Done:** useCallback where the callback only depends on route params; the mount-only effects keep their semantics with a disable comment.

Now visible after adding `eslint-plugin-react-hooks`. Each is a "load
once on mount" effect that omits a `load`/`refresh` callback from its
deps. Mostly harmless today; each one is a stale-closure bug waiting for
a prop to change.

- **Decide:** per effect, wrap the callback in `useCallback` and list it,
  or keep the mount-only semantics and say so with a comment plus an
  `eslint-disable-next-line`.
- **Recommendation:** fix them in one pass; most become `useCallback` +
  `[chapterId, date]`.

### 13. No web unit tests; e2e only against production - **Done** (M)

**Done:** Vitest on the pure helpers and a locale-completeness test (30 tests); a preview stack is still not planned.

`web/` has zero tests. The Playwright suite runs against the live site
with the live admin account (`e2e/README.md` explains why), so it can't
test anything destructive, and a red run means production is already
broken.

- **Decide:** add Vitest + Testing Library for the pure helpers
  (`lib/formatMeeting.ts`, `lib/week.ts`, `lib/rsvpHistory.ts`, i18n
  completeness) and component logic, and/or a preview stack for e2e.
- **Recommendation:** helper tests now (cheap, catch the date/timezone
  bugs this app keeps finding); a preview stack only if the team grows.

### 14. A 586 kB main bundle and one 4,750-line stylesheet - **Done** (M)

**Done:** admin/facilitator pages and the Markdown renderer are lazy chunks; main bundle 425 kB (gzip 122 kB). The stylesheet is untouched.

Vite warns on every build. Every admin page, the markdown renderer, and
all Capacitor plugins ship to a signed-out visitor opening a shared
meeting link. `index.css` is one file with 626 rules and 266 inline
`style={{}}` props in components alongside it.

- **Decide:** route-level `React.lazy` for `/admin/*`, facilitator
  screens and the markdown renderer; whether to split the stylesheet
  per page or adopt CSS modules.
- **Recommendation:** lazy-load the admin and facilitator routes (a
  two-hour change, roughly halves the first load); leave the CSS until
  a redesign forces it.

### 15. Chat polling interval and cost - **Done** (S)

**Done:** no polling while the tab is hidden; one poll on return.

Chat polls every 5 s per open tab (a deliberate non-WebSocket choice,
CLAUDE.md). Each poll is two DynamoDB Queries. With ~100 groups it is
nothing; with 1,000 concurrent open chats it is ~400 requests/s.

- **Decide:** at what scale to add back-off (slow to 15 s when the tab
  is hidden or idle) - or confirm it's not worth touching.
- **Recommendation:** hidden-tab back-off only; it's ten lines and
  removes the biggest waste.

## Mobile

### 16. Universal links / app links (M)

Shared `https://app.practicalphilosophy.club/chapters/...` links open
the browser, not the app, even when the app is installed. The routing
inside the app already exists (`native.ts`); what's missing is the
`.well-known` files on the site and the store-side associations
(`mobile/README.md` → Later).

- **Decide:** worth doing before or after the first store release
  settles; needs the Apple Team ID and the Android signing SHA-256.
- **Recommendation:** after the current store builds are approved.

### 17. Store release checklist is manual (S)

Version bump in two places, Play's Data safety form (now out of date
after the location permission), screenshots - all by hand
(`mobile/README.md`). The release scripts automate only the build and
upload.

- **Decide:** a `release:bump` script that sets both version numbers,
  and a short pre-release checklist in the README.
- **Recommendation:** do the script; it's the step most likely to be
  forgotten.
