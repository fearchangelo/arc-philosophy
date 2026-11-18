# arc-philosophy

Practical Philosophy Network — a WhatsApp-and-Meetup hybrid for running
Practical Philosophy meetup chapters (chat, membership, meetings/RSVP,
admin oversight) across ~100 chapters in 30 countries.

## Stack

- TypeScript end-to-end, npm workspaces: `api/`, `web/`, `infra/`.
- `api/` — Lambda handlers behind an API Gateway HTTP API (Cognito JWT
  authorizer).
- `web/` — React + Vite SPA, served from S3 + CloudFront.
- `infra/` — AWS CDK (TypeScript): API Gateway, Lambda, DynamoDB
  (single-table, on-demand), S3, CloudFront, Cognito (Google federation +
  phone/OTP custom auth), EventBridge Scheduler, Budgets, IAM.
- Vitest for tests, ESLint (flat config) + Prettier for lint/format.

## Domain vocabulary

- **Chapter** — usually one per city; has a name, logo, group photo,
  preferred language, timezone, and a chat-enabled/announcement-only
  toggle. Shown to users in the app and in `docs/SPEC.md` as **"Group"**
  (renamed 2026-09) — the codebase, API routes, and data model
  (`Chapter`, `ChapterMembership`, `/chapters/...`) intentionally still
  say "Chapter" throughout. Don't rename code identifiers to match the
  UI copy unless asked.
- **Member** — signs in via Google SSO or email+password, plus Sign in
  with Apple in the iOS app only (phone+SMS-OTP is built but **disabled**
  — see Durable gotchas), joins a chapter, can chat/RSVP.
- **Leader** — 1+ per chapter, appointed by an Admin; runs the chapter's
  chat and meetings. Shown to users as **"Facilitator"**; code keeps
  `leader` (same rule as Chapter/Group).
- **Admin** — single global tier; manages chapters, Leaders, other Admins,
  the audit log, analytics, and the weekly photo collation.
- **RSVP** — a Member's stated intent to attend a Meeting (known to be
  unreliable; Leaders separately report actual attendance).
- **Weekly Topic** — the image+text an Admin publishes each week and
  auto-posts to chapters' chats. "All groups" publishes the global topic;
  "Select groups" (added 2026-10) publishes to chosen chapters only,
  stored as their `TopicOverride` for that week, which wins over the
  global one — so distinct topics can run simultaneously. Leaders still
  can't set their own.
- **Announcement-only** — a per-chapter chat mode where only
  Leaders/Admins can post.
- **Audit Log** — a record of every admin/leader action, visible only to
  Admins.

## Where to look

- Product spec (roles, permissions, domain model, decisions):
  [`docs/SPEC.md`](docs/SPEC.md).
- Technical plan (stack rationale, architecture, phases, open questions):
  [`docs/PLAN.md`](docs/PLAN.md).

## UX standards

Always stick to this app's existing UX standards. Follow existing colors,
layouts, fonts, styles, and wording — don't introduce a one-off visual
treatment when an established pattern already covers the case. In
particular: a screen's primary action (Save/Add/Create/Publish/Submit)
uses the plain `.btn` class (purple `var(--accent)` background, white
text) — `.btn outline` is for secondary actions (Cancel, view-only links,
filters) only, never the main call-to-action of a form.

## Durable gotchas

- Chat is **short polling by design**, not WebSockets — a deliberate
  cost/ops tradeoff (see PLAN.md → Stack). Don't "upgrade" it to
  WebSockets without revisiting that tradeoff explicitly.
- No always-on compute (no EC2) — everything is Lambda/API
  Gateway/DynamoDB/S3/CloudFront. Don't introduce an always-on process
  without a reason as strong as the sibling project's WhatsApp session
  requirement.
- Relaxed HA is intentional: scheduled maintenance windows and occasional
  outages are explicitly accepted (see PLAN.md → Operational Concerns).
  Don't over-engineer redundancy the product doesn't need.
- Phone sign-in is **disabled** for now: two flags, both named
  `PHONE_SIGNIN_ENABLED` (`web/src/lib/phone-auth.ts` and
  `infra/lib/constructs/api.ts`), are `false`, so the app hides it and
  `POST /auth/phone/start` returns 503. The code stays built, tested and
  deployed; finishing or removing it is a ROADMAP.md item. Don't treat
  phone sign-in as a live way in when reasoning about users or reach.
- Phone sign-in uses Cognito's **custom auth challenge** Lambda triggers
  (`api/src/auth/`), not the newer built-in passwordless flow — keep it
  that way unless there's a real reason to revisit (see PLAN.md → Stack).
  SMS cost/deliverability across 30 countries is a known, unresolved risk
  (PLAN.md → Risks) — don't assume phone sign-in is free or universally
  deliverable when reasoning about cost or reach.
