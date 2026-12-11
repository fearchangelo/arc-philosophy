# Technical Plan

## Stack

TypeScript end-to-end, npm workspaces (`api`, `web`, `infra`), AWS CDK
(TypeScript) for infrastructure — the same toolchain as
`arc-personal-assistant`. Every AWS choice below is made against a hard
constraint: **low cost and low operational overhead**, for a product with
bursty, low-frequency traffic (a chapter is quiet most of the week, active
around meeting day; even a 5,000-member chapter's chat is
announcement-heavy, not high-throughput).

- **API Gateway HTTP API** (not REST API) + Lambda. HTTP API is
  meaningfully cheaper per request and has a built-in JWT authorizer
  against Cognito — no custom authorizer Lambda to write or operate.
  Pay-per-request suits traffic that's bursty across 100 chapters in
  different timezones.
- **Chat = short polling**, not WebSockets: a plain
  `GET /chapters/{id}/messages?since=<cursor>` Lambda. No WebSocket API,
  no persistent connections, no connection-state table to manage. This is
  the single biggest lever keeping the 5,000-member-chapter chat cheap —
  the poll interval is a tunable to revisit if usage patterns prove it
  wrong (see Risks).
- **DynamoDB, single-table design, on-demand capacity.** No capacity
  planning needed for bursty, timezone-scattered traffic. At ~100
  chapters, nearest-chapter suggestion does **not** need geospatial
  indexing (e.g. a geohash GSI) — fetch/cache all chapters and compute
  distance (Haversine) against the browser's geolocation in Lambda. This
  avoids a class of complexity that would be premature at this scale.
- **Cognito User Pool with Google as a federated identity provider**, via
  Cognito Hosted UI. Hosted UI handles the OAuth redirect/callback flow
  and JWT issuance with near-zero custom auth code — appropriate here
  because, unlike `arc-personal-assistant`'s two-pre-created-user flow,
  this product needs open self-service signup. Role is **not** encoded in
  the JWT except possibly the small, rarely-changing global Admin set (a
  Cognito Group is fine there); chapter-scoped Leader status is a
  DynamoDB relation checked per request, since Leader assignment changes
  without requiring token reissuance.
- **S3 (private) + CloudFront (Origin Access Control)** for the web app,
  and separately for media (chapter logos/photos, meeting photos), with
  **presigned S3 PUT URLs** for uploads — avoids routing large binaries
  through Lambda/API Gateway payload limits. CloudFront's edge network
  matters more here than in sibling projects, since this audience is
  genuinely global (30 countries).
- **Web frontend: React + Vite + TypeScript.** Unlike the sibling
  project's no-build-step plain HTML/JS, this product's surface area
  (chat, meetings, admin dashboards) warrants a real component build.
- **EventBridge Scheduler → Lambda** for background jobs: recurring
  meeting occurrences are computed on read via RRULE expansion rather
  than a cron that writes rows (simpler, no missed-cron-window risk); the
  scheduled jobs are the weekly cross-chapter photo collation (Phase 3)
  and the meeting reminders (an hourly run that
  catches each group's local morning, plus fixed daily and Sunday runs).
  The weekly topic's Sunday publish is an **Admin-initiated action**,
  not a cron trigger.
- **No EC2.** Nothing here needs an always-on external protocol session
  (unlike the sibling project's Baileys/WhatsApp connector), so 100% of
  this system is Lambda/API Gateway/DynamoDB/S3/CloudFront: zero
  always-on compute cost.
- **Email + password sign-in** uses Cognito's `USER_PASSWORD_AUTH` flow
  on the same app client (`web/src/lib/email-auth.ts`), with sign-up and
  password reset in the app. It's the default sign-in screen; Google sits
  under it.
- **Sign in with Apple** (iOS app only) is native, not a Cognito Hosted
  UI identity provider: iOS's Apple ID sheet
  (`mobile/ios/App/App/AppleSignInPlugin.swift`) returns an identity
  token, the public
  `POST /auth/apple/start` (`api/src/auth/start-apple-signin.ts`)
  verifies it against Apple's JWKS and finds or creates the Cognito user
  by email, and the app then runs the same CUSTOM_AUTH triggers phone
  sign-in uses, answering with that token (`verify-challenge.ts` checks
  it again). That needs no Services ID or Sign in with Apple key, only the
  App ID's Sign in with Apple capability and its entitlement. Not offered
  on the web or Android: a web version would need the Hosted UI provider
  (Services ID + key).
- **Phone/SMS-OTP sign-in** is built but **switched off**
  (`PHONE_SIGNIN_ENABLED` in `infra/lib/constructs/api.ts` and
  `web/src/lib/phone-auth.ts`); while off, `POST /auth/phone/start`
  returns 503 before any billed call. When on, it is **a Cognito custom
  auth challenge**, not the
  newer built-in passwordless `USER_AUTH` flow — the custom-challenge
  Lambda-trigger mechanism (`DefineAuthChallenge`/`CreateAuthChallenge`/
  `VerifyAuthChallengeResponse`) has been stable for years and is fully
  documented, versus a newer API this repo has no way to verify by
  deploying. The phone number is the Cognito `Username` itself (not an
  alias). `CreateAuthChallenge` sends a fresh 6-digit code by SNS on every
  challenge round (capped at 3 attempts by `DefineAuthChallenge`) —
  **see Risks for SMS cost/deliverability across 30 countries**, which is
  the real complexity here, not the auth mechanism itself. A small public
  (unauthenticated) endpoint, `POST /auth/phone/start`, exists only
  because `CUSTOM_AUTH` requires the user to already exist — it
  provisions the Cognito user (via `AdminCreateUser` +
  `AdminSetUserPassword` with a random, never-used, immediately-permanent
  password, to skip the `FORCE_CHANGE_PASSWORD` state) before the browser
  talks to Cognito's `InitiateAuth`/`RespondToAuthChallenge` directly —
  the same "public client, no backend proxy" shape as the Hosted UI token
  exchange already uses. That endpoint is rate-limited per phone number
  and per IP (`api/src/auth/rate-limit.ts`).
- **AWS Budgets** alarm — a notification, not a hard spending cutoff.
  Dollar threshold TBD once real sizing exists (see Open Questions).

## Architecture

```
Browser <-> [CloudFront -> S3: React/Vite SPA]
                |
                |-- (Cognito Hosted UI login redirect, Google federation)
                |-- (phone: POST /auth/phone/start, then InitiateAuth/
                |    RespondToAuthChallenge straight to Cognito - CUSTOM_AUTH
                |    triggers SMS via SNS)
                v
        [Cognito User Pool: Google IdP + phone/OTP custom auth]
                |  JWT bearer token
                v
        [API Gateway HTTP API (Cognito JWT authorizer)] -> [Lambda handlers]
                                                                    |
                          -----------------------------------------------------
                          |                |                |                |
                   [Chapters/          [Chat: short      [Meetings/       [Admin: audit
                    membership          polling GET       RSVP CRUD]       log, analytics,
                    CRUD]               messages]                          Leader/Admin mgmt]
                          |                |                |                |
                          -----------------------------------------------------
                                                |
                                        [DynamoDB: single table,
                                         on-demand capacity]

Photo/logo upload -> [Lambda: presign] -> [S3 (private)] -> [CloudFront]

[EventBridge Scheduler] -> [Lambda: weekly photo collation]
                        -> [Lambda: meeting reminders] -> notifications + push

Android/iOS apps (Capacitor, mobile/) wrap the same SPA.
```

## Operational Concerns

- **Cost control**: an AWS Budgets alarm is the guardrail (same pattern
  as sibling projects) — a notification, not an automatic throttle.
- **Relaxed HA is intentional**: the product accepts scheduled daily/weekly
  maintenance windows and occasional outages, so the architecture doesn't
  spend effort on multi-region failover, read replicas, or similar
  redundancy the product explicitly doesn't need.
- **Chat polling interval** is a tunable, not a fixed constant — watch
  real usage on the largest (5,000-member) chapters and adjust if request
  volume or perceived latency becomes a problem.
- **Single-Admin bootstrap**: the first Admin account is created via a
  manual setup step (e.g. a one-off script or direct DynamoDB/Cognito
  write), documented as a runbook step when `infra/` is built — not a UI
  flow.
- **Media lifecycle/retention**: not yet decided — see Open Questions.
- **SNS SMS sandbox**: a new AWS account's SNS SMS sending starts in a
  sandbox mode that can only deliver to phone numbers you've manually
  verified in the SNS console, with a very low default monthly spend
  limit. Phone/OTP sign-in will only work for verified test numbers until
  AWS Support approves production access (a manual request, not something
  `cdk deploy` can do) and the spend limit is raised — add this as a
  deploy prerequisite alongside the ones below, and see Risks for the
  ongoing cost/deliverability picture once that's granted.
- **Deploying** (first-time setup — see Prerequisites below):
  1. `npm run build --workspace web` (CDK's `WebFrontend` construct deploys
     `web/dist`, so it must exist before `cdk synth`/`cdk deploy`).
  2. Put the alert address in `infra/cdk.context.json` (gitignored):
     `{ "notificationEmail": "you@example.com", "appZoneId": "<zone id>" }`
     (`appZoneId` is the app domain's Route 53 hosted zone, which
     `CertStack` imports). Then `cdk deploy --all`
     from `infra/`. First deploy uses a `localhost` OAuth callback URL as
     a placeholder.
  3. Note the `WebUrl` output, then redeploy with
     `webCallbackUrl` set to `https://<WebUrl>/callback` (in
     `cdk.context.json`, or via `--context`) so
     Cognito's Hosted UI redirects to the real deployed frontend (see
     `infra/lib/philosophy-stack.ts`'s comment on this chicken-and-egg).
  4. Populate the `philosophy/google-oauth-client-secret` Secrets Manager
     entry with the real value via the AWS Console (never the CLI/shell),
     and put the matching client ID in `cdk.context.json` as
     `googleClientId` (or pass `--context googleClientId=...`).
- **Prerequisites this repo can't automate**: an AWS account with CDK
  bootstrapped (`cdk bootstrap`); a Google Cloud OAuth client (Web
  application type, authorized redirect URI = the Cognito domain's
  `/oauth2/idpresponse`) created in Google Cloud Console; and, for phone/
  OTP sign-in to work beyond manually-verified test numbers, an AWS
  Support request to move SNS SMS out of sandbox mode plus a raised
  spending limit (see the SNS SMS sandbox note above) — all manual,
  human-only setup steps.

## Repo Structure

```
arc-philosophy/
  docs/                # SPEC, PLAN, BACKLOG, features/ (planned-feature specs)
  api/                 # Lambda handlers + business logic (@philosophy/api)
    src/
      http/             # single Lambda router (routed by event.routeKey)
      auth/             # phone/OTP custom-auth triggers + rate limit
      chapters/ chat/ meetings/ locations/ topics/ topic-catalog/
      topic-suggestions/ reports/ inbox/ notifications/ push/
      admin/            # audit log, analytics, user management
      collation/ jobs/  # scheduled jobs (photo collation, reminders)
      flags/ privacy/ profile/ media/ geocode/ i18n/ lib/
  web/                 # React + Vite SPA (@philosophy/web)
    src/ pages/ components/ lib/ i18n/
  mobile/              # Capacitor Android + iOS apps (see mobile/README.md)
  e2e/                 # Playwright end-to-end tests
  scripts/             # seed + maintenance scripts
  infra/               # AWS CDK app (@philosophy/infra)
    lib/constructs/     # Table, Auth, Api, WebFrontend, Budget, jobs, ...
```

No `connector/` workspace (no multi-channel bot concern — this is a
single native web app, not a bot bridging to an external chat platform).
No `shared/` workspace yet either; `api` and `web` each keep their own
copy of the domain types (`api/src/types.ts` / `web/src/lib/types.ts`) —
the duplication grew with Phase 2's Meeting/RSVP types and is worth
revisiting if a third consumer (a native app) shows up, or if the two
copies start actually drifting.

**Built so far**: all three phases below. Phase 1: chapter directory +
nearest-chapter lookup, join/leave, Leader appointment/removal by email,
chapter editing, chat with self-mute/Leader-mute/announcement-only, the
audit log. Phase 2: manual and recurring meeting scheduling computed on
read and materialized on first RSVP/attendance report, RSVP with
per-member status, a Leader/Admin-only RSVP list, Leader-reported
attendance with a presigned-S3 photo upload, and the global weekly topic
(keyed by ISO week, Admin-published, auto-announced to every chapter's
chat except those with their own Leader override). Phase 3: an admin
analytics summary (meetings/chapters-active/attendance totals plus a
per-week breakdown) backed by a new GSI so it doesn't need a full table
scan, a weekly cross-chapter photo collation (an EventBridge-scheduled
job, Monday 06:00 UTC, regenerable on demand — see the note in
Implementation Phases below on what "collation" means here), and
pagination + a client-side filter on the audit log view. Then: phone
number + SMS-OTP sign-in as a second option alongside Google (a Cognito
custom auth challenge — see Stack above); a code-review pass that found
and fixed ten real bugs (see git history around "Fix all ten issues from
a code-review round" for the full list — a missing `Bearer ` prefix that
would have 401'd every authenticated request was the most severe); a
Topic Catalog (reusable {name, description} library, independent of the
Weekly Topic publish/override flow) with a `topic` field added to
Meeting so a historical meeting can record what was actually discussed.
The CDK stack wires all of it together (DynamoDB with GSI1, Cognito +
Google Hosted UI + phone/OTP custom auth, HTTP API, S3 + CloudFront for
both the web app and media, EventBridge Scheduler), and every resource
it creates is tagged `Project=arc-philosophy`.

Since then (see `SPEC.md` for the product view): email + password
sign-in; attendance controls (capacity, waitlist, RSVP cutoff,
late-cancel window, check-in) with an RSVP history log and reliability
report; saved meeting locations; meeting reviews; the Inbox and
notifications with push; meeting reminders; Select-groups weekly topics;
the Member activity log; data export and account deletion; UI
translations; link previews for shared group pages; the Android and iOS
apps; member suspension; and four feature-flagged backlog items
(donations, topic suggestions, meeting instructions, reporting).

**Deployed and live** as of this writing: `PhilosophyStack` is running in
`ca-central-1` with a real Google OAuth client wired end-to-end (verified:
Hosted UI correctly redirects to Google's consent screen). Seeded with
real content via `scripts/seed/` (see that folder's README): 84 chapters
(76 with a real group photo) from practicalphilosophy.club's locations
page, 1,613 historical meetings with real attendance counts and topics
backfilled from a 38-week attendance spreadsheet, and 38 topics in the
catalog. Admin accounts were bootstrapped by adding real Cognito users to
the `Admins` group. **Still open**: phone/OTP sign-in is switched off and
would still be SNS-sandbox-limited to manually-verified numbers.

## Implementation Phases

1. **Foundation** — Google SSO login (Cognito Hosted UI), chapter
   directory with nearest-chapter suggestion, join/leave a chapter,
   Leader assignment (Admin action), per-chapter chat (short polling,
   text+emoji, self-mute, Leader mute, announcement-only toggle), and a
   basic admin audit log.
2. **Meetings** — manual and recurring meeting scheduling (RRULE
   expansion on read), RSVP, the global weekly topic with per-chapter
   Leader override, and Leader-reported attendance with meeting photos
   (presigned S3 upload).
3. **Insight** — admin analytics dashboard (meetings/week, attendance
   trends), the weekly cross-chapter photo collation (EventBridge
   Scheduler job), and expanded audit log views. **Scope note**:
   "collation" here means a generated gallery/list of that week's meeting
   photos across chapters (`Collation` record: an array of photo URLs +
   metadata), not a single flattened composite image — actual image
   compositing (a photo-grid JPEG, say) would need real image-processing
   infra (e.g. a Lambda layer for `sharp`) that wasn't judged worth the
   added complexity for this phase. Revisit if a literal single-image
   collage turns out to matter.

## Risks

- **Chat-polling cost/scale** at 5,000 members per chapter — the interval
  is a tunable; revisit if real usage proves it too chatty or too
  laggy.
- **Cross-border data handling** across 30 countries — see Open
  Questions on data retention/privacy.
- **Single global Admin tier** is a concentration-of-power / bus-factor
  risk — accepted for MVP simplicity, revisit if the network's Admin
  workload grows.
- **Google-only SSO** — no longer a lock-in risk: email + password
  sign-in covers Members without a Google account.
- **SMS cost and deliverability across 30 countries** is a real,
  unresolved risk for the phone/OTP sign-in path: per-message SNS pricing
  varies enormously by country, some countries require sender-ID or
  template pre-registration before SMS is deliverable at all, and carrier
  filtering/blocking of OTP-style messages is common and country-specific.
  This directly cuts against the "low cost" constraint in a way Google
  SSO never did (Google sign-in costs nothing per user; every phone
  sign-in costs real money and might just not arrive in some countries).
  Mitigations so far: phone sign-in is switched off, and when on, code
  requests are rate-limited per number and per IP — see Open Questions.
- **Localization** — 30 countries means real variance in language and
  timezone. The UI is translated into seven languages and times follow
  each group's timezone, but content (weekly topics, catalog entries) is
  still written in one language.

## Open Questions

These are gathered from product discussions but not yet resolved — they
should stay visible here rather than being silently decided by whoever
implements a given phase:

- **Data retention / privacy policy** for photos, messages, and audit
  logs across 30 countries, given jurisdictional variance (e.g.
  GDPR-like regimes).
- **Additional SSO providers**: whether/when to add Facebook or others
  beyond Google.
- **Exact AWS monthly cost estimate** — deferred until this architecture
  is reviewed and real load/concurrency assumptions exist. Order-of-
  magnitude expectation is tens of dollars/month at the current
  ~100-chapter scale, but that is a placeholder, not a committed number.
- **Phone sign-in: turn it back on?** If so, should it be offered
  everywhere or only in countries with reasonable SNS SMS
  pricing/deliverability (no country restriction exists today), and is
  an SNS spend limit needed on top of the per-number/per-IP rate limits?
