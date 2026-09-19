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
  weekly cross-chapter photo collation (Phase 3) is the one true
  scheduled job. The global weekly topic's Sunday publish is an
  **Admin-initiated action**, not a cron trigger.
- **No EC2.** Nothing here needs an always-on external protocol session
  (unlike the sibling project's Baileys/WhatsApp connector), so 100% of
  this system is Lambda/API Gateway/DynamoDB/S3/CloudFront: zero
  always-on compute cost.
- **AWS Budgets** alarm — a notification, not a hard spending cutoff.
  Dollar threshold TBD once real sizing exists (see Open Questions).

## Architecture

```
Browser <-> [CloudFront -> S3: React/Vite SPA]
                |  (Cognito Hosted UI login redirect, Google federation)
                v
        [Cognito User Pool: Google IdP, self-service signup]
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

[EventBridge Scheduler] -> [Lambda: weekly photo collation] (Phase 3)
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

## Repo Structure

```
arc-philosophy/
  docs/
    SPEC.md
    PLAN.md
  api/                # Lambda handlers + business logic
    src/
      chapters/        # chapter CRUD, nearest-chapter lookup
      chat/            # short-polling message endpoints, mute state
      meetings/        # meeting CRUD, RSVP, recurrence expansion
      admin/           # Leader/Admin management, audit log, analytics
      lib/             # dynamo client, auth helpers
  web/                 # React + Vite SPA
  infra/               # AWS CDK app (API GW, Lambda, DynamoDB, S3,
                        #  CloudFront, Cognito, EventBridge, Budgets, IAM)
```

No `connector/` workspace (no multi-channel bot concern — this is a
single native web app, not a bot bridging to an external chat platform).
No `shared/` workspace yet either; revisit once Meeting/RSVP types are
duplicated enough between `api` and `web` to justify it (likely Phase 2).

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
   Scheduler job), and expanded audit log views.

## Risks

- **Chat-polling cost/scale** at 5,000 members per chapter — the interval
  is a tunable; revisit if real usage proves it too chatty or too
  laggy.
- **Cross-border data handling** across 30 countries — see Open
  Questions on data retention/privacy.
- **Single global Admin tier** is a concentration-of-power / bus-factor
  risk — accepted for MVP simplicity, revisit if the network's Admin
  workload grows.
- **Google-only SSO** is a lock-in risk for Members without a Google
  account until other providers are added.
- **Localization** — 30 countries means real variance in language and
  timezone; Phase 1 stores per-chapter language/timezone but does not yet
  commit to a full UI localization strategy.

## Open Questions

These are gathered from product discussions but not yet resolved — they
should stay visible here rather than being silently decided by whoever
implements a given phase:

- **Data retention / privacy policy** for photos, messages, and audit
  logs across 30 countries, given jurisdictional variance (e.g.
  GDPR-like regimes).
- **Additional SSO providers**: whether/when to add Facebook or others
  beyond Google.
- **Meeting-reminder notifications** ahead of a native mobile app
  existing (email vs. browser push vs. none for MVP).
- **Exact AWS monthly cost estimate** — deferred until this architecture
  is reviewed and real load/concurrency assumptions exist. Order-of-
  magnitude expectation is tens of dollars/month at the current
  ~100-chapter scale, but that is a placeholder, not a committed number.
