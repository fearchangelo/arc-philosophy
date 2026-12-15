# Practical Philosophy Network — Product Spec

_Naming note: the app calls this a **Group**. The codebase, API routes,
and data model still use `Chapter` internally (see `CLAUDE.md`) — this
doc uses the product-facing name throughout except in Data Model below,
which documents the actual entity names. Likewise the app calls a
**Leader** a **Facilitator**; the code and this doc's data model keep
`leader`._

## Overview

A WhatsApp-and-Meetup hybrid purpose-built for Practical Philosophy
meetup groups: members join a local group, chat with the group, RSVP
to weekly meetings, and see what their group has been up to. Admins get
network-wide visibility across all groups.

## Users & Access Control

- Three tiers: **Admin** (global), **Leader** (per group), **Member**.
- Members sign in, all self-service:
  - **Email + password** — sign-up, sign-in and password reset in the
    app (Cognito `USER_PASSWORD_AUTH`). Signed-out visitors land here.
  - **Google SSO** (Cognito Hosted UI), offered under the email form.
  - **Sign in with Apple** — iOS app only, above the Google button
    (App Store guideline 4.8 requires it wherever Google sign-in is
    offered). The account is keyed by the Apple ID's email, which may be
    an `@privaterelay.appleid.com` address if the user chose to hide
    theirs; an existing confirmed email+password account with the same
    address is the same account.
  - **Phone number + SMS one-time code** — built but **switched off**
    (`PHONE_SIGNIN_ENABLED`, see `PLAN.md` → Risks). The phone number
    _is_ the account identifier (Cognito `Username`); a fresh 6-digit code
    is texted on each attempt, valid for 5 minutes, up to 3 tries, and
    requests are rate-limited per phone number and per IP.
- No self-service signup for Leaders/Admins — those are appointments made
  by an Admin.
- There is a single global Admin tier (no regional/scoped admins). **The
  first Admin account is seeded manually during setup, not created
  through the app.**

## Groups

- Usually one per city. ~100 groups today, across 30 countries.
- Fields: name, city, logo, group photo, preferred language, timezone,
  and a chat-enabled/announcement-only toggle (set by Leader or Admin).
- When browsing groups to join, a Member is suggested the group
  nearest to them, using browser geolocation matched against each
  group's city.

## Roles & Permissions

### Members

- Sign in, browse groups (with nearest-group suggestion), join one.
- Send chat messages (text + emoji) if the group's chat is open.
- Self-mute: hide messages from all other Members, keeping only
  Leader/Admin messages visible.
- RSVP to meetings, add them to a calendar, browse nearby meetings.
- Rate and comment on a meeting they attended (visible to the group).
- Message their group's Facilitators privately (Inbox).
- Report another member, and suggest topics for the Topic Catalog
  (both feature-flagged — see Feature Flags).
- Download their data or delete their account (Profile).

### Leaders

Everything a Member can do in their own group, plus:

- Edit their group's details (name, location, description, meeting
  address, logo, group photo). Marking a group active/inactive stays
  Admin-only.
- Send and moderate chat: mute an individual Member from posting, or
  toggle the whole group to announcement-only.
- Create and edit meetings, including recurring ones (e.g. "every
  Thursday"), with the attendance controls described under Meetings.
- Run check-in, and after a meeting post the group photo and report the
  actual attendance count (RSVP is known to be unreliable, so this is a
  separate figure).
- Message some or all of the group's members (Inbox announcements) and
  answer members' Inbox threads.
- Handle member reports (feature-flagged).
- Suspend a member: removes them from the group, takes them off every
  upcoming meeting, and suspends the account across the app. A suspended
  account can still sign in, edit its profile, and download or delete its
  data, but sees no groups or meetings - just "Your account is
  suspended" with links to the Terms and Guidelines. A Facilitator can't
  suspend a co-Facilitator or an Admin; only an Admin can lift a
  suspension.

### Admins

- Create and edit groups.
- Appoint and remove Leaders (per group).
- Appoint and remove other Admins.
- Publish the weekly topic to all groups or to selected groups.
- Maintain the Topic Catalog and review topic suggestions.
- Turn feature flags on and off.
- Manage users (profile details, data export/deletion).
- View the audit log (admin/leader actions) — visible to Admins only.
- View network-wide analytics.
- Generate the weekly cross-group photo collation.

## Meetings

- Fields: date, time, address, optional recurrence rule (e.g. weekly on a
  given day).
- Members RSVP ahead of time. A group's upcoming meetings are listed 30
  weeks ahead.
- A past meeting's page keeps its location and special instructions.
- After the meeting, the Leader posts a group photo and reports the
  actual attendance count.
- Attendance controls, all off by default, set per meeting or for a whole
  series: a capacity (Facilitators don't count), a waitlist (spots go to
  the next in line automatically, or a Facilitator picks), an RSVP cutoff
  (hours before the start), a late-cancel window, and a check-in
  checklist. Finishing check-in flags whoever RSVP'd but wasn't checked in
  as a no-show (or excused), and the headcount becomes the attendance.
  Once a meeting has started, check-in is always available to its
  Facilitators, even if the checklist was off, and never closes: they can
  reopen it from the meeting's page or its attendance report at any time,
  change it and finish again.
- Every RSVP change is logged (going, cancelled, waitlist, check-in), so a
  cancellation no longer erases the RSVP. Facilitators/Admins see each
  member's history (late cancels, no-shows, when they tend to cancel) on
  the RSVP list and a per-group reliability report with CSV export.
  Members never see their own record. History starts when this shipped
  (2026-10); nothing before it was kept.
- Until a meeting starts, a Facilitator can take a member off its RSVP
  list or waitlist (optionally off all the group's upcoming meetings too),
  or move someone who's going to the waitlist. The member gets a
  notification saying a Facilitator opened the space for someone who'll
  attend and that they can RSVP again. Neither counts against the
  member's reliability record.
- Each group keeps a list of saved locations (name + address) that
  meeting, series and default-address fields pick from. A meeting copies
  the address, so editing or removing a saved location never changes
  meetings already set there.

## Chat

- Near-real-time via short polling — **not** WebSockets. A deliberate
  cost/ops tradeoff: see `PLAN.md` → Stack.
- Only a group's members can read its chat — a non-member (signed in or
  not) sees the group's preview page instead. Admins are the exception:
  they can always read every group's chat without joining, for
  moderation.
- Text and emoji only. Members cannot send images (Leaders post the
  meeting photo separately, not as a chat attachment).
- A Member can self-mute all non-Leader/Admin messages.
- A Leader/Admin can mute a specific Member, stopping them from posting.
- A Leader/Admin can set the whole group to announcement-only, where
  only Leaders/Admins can post — intended for very large groups (up to
  5,000 members) where open chat doesn't scale well.

## Weekly Topic

- An image + text description (plus jump-off questions when picked from
  the catalog), published every Sunday and auto-posted to every group's
  chat. An Admin can instead publish a topic to selected groups only
  ("Select groups"); those groups get it as their override for the week
  instead of the all-groups one, so two or more distinct topics can run
  the same week. Only Admins publish — Leaders can't set their own.

## Topic Catalog

- A separate, reusable library of discussion topics (name, description,
  jump-off questions),
  independent of the Weekly Topic above — this is a reference list to
  pick from (or add to) when writing a topic, not itself something that
  gets published anywhere. Browsable by Leaders (Facilitators) and
  Admins only; only Admins add to it. A plain Member still sees a
  meeting's own topic details on that meeting's page.
- Each Meeting also carries its own `topic` field (nullable) — a record
  of what was actually discussed, separate from whatever the Weekly
  Topic mechanism published that week.
- **Topic suggestions** (feature-flagged): any Member can suggest a topic
  (name + jump-off questions); it waits as `pending` until an Admin
  approves it into the catalog or rejects it. A fuller review workflow is
  planned — see [`features/topic-manager.md`](features/topic-manager.md).

## Reviews & Donations

- After a meeting, attendees can leave a 1–5 star rating and a comment,
  visible to the group.
- A group can set a donation link; after leaving a review, a member sees
  a "glad you enjoyed it" prompt offering it (feature-flagged).

## Inbox & Notifications

- **Notifications**: an in-app list plus push on the mobile apps — role
  appointments, meeting reminders (Monday "this week" and meeting-day
  "today", in each group's local morning), meeting cancelled/changed, and
  waitlist promotion.
- **Inbox**: each Member has a private thread with their group's
  Facilitators; Facilitators can also send one-way announcements to some
  or all of the group's members.

## Feature Flags

Some features are built but off until an Admin turns them on (Admin →
Feature flags): `donations`, `topicSuggestions`, `meetingInstructions`
(per-meeting guidance beyond the group's address hint), and `reporting`.

## Privacy

- "Download my data" and "Delete my account" on the Profile page
  (GDPR-style access and erasure); Admins can do the same for a member.
- Legal pages (terms, privacy) are in the app.

## Audit Log

- Every Admin and Leader action is logged (e.g. group edits, Leader/Admin
  appointments, mutes, chat-mode toggles).
- A separate **Member activity** log records what Members do for
  themselves: sign-up, joining/leaving a group, RSVPs and waitlist
  changes, profile edits (which fields, not values), reviews, reports,
  topic suggestions, chat self-mute, and data exports. Chat messages
  aren't logged there (they're already stored). Entries expire after one
  year and are deleted with the account.
- Both are visible only to Admins, as two tabs of the Audit Log screen.

## Web Frontend

- A responsive web app, usable by all three roles (Admin, Leader,
  Member) — built first.
- The web app is a **permanent, fully-supported option**, not a
  throwaway MVP step: once native iOS/Android apps exist, anyone who
  doesn't want to install an app can keep using the web app instead.
- Native **Android and iOS apps** wrap the same web app (Capacitor) and
  add push notifications.
- The UI is translated into English, German, Spanish, French, Japanese,
  Portuguese and Traditional Chinese.
- Shared group links show a proper preview (image + name) in WhatsApp and
  other apps.

## Data Model (conceptual)

- **Chapter** — id, name, city, logo, group photo, language, timezone,
  chat mode.
- **Member** — id, profile (from Google SSO).
- **ChapterMembership** — chapter id, member id, role (`member` |
  `leader`), mute state.
- **Meeting** — id, chapter id, date, time, address, recurrence rule.
- **RSVP** — meeting id, member id.
- **WaitlistEntry** — meeting id, member id, joined at.
- **RsvpLogEntry** — chapter id, meeting date, member id, action,
  timestamp, hours before start.
- **CheckIn** — meeting id, member id, status (here / no-show / excused).
- **Location** — chapter id, name, address.
- **ChatMessage** — chapter id, sender id, text, timestamp.
- **WeeklyTopic** — week id, image, text.
- **AuditLogEntry** — actor id, action, target, timestamp.
- **TopicCatalogEntry** — slug, name, description, jump-off questions.
- **TopicOverride** — chapter id, week id, image, text (a Select-groups
  publish).
- **TopicSuggestion** — name, jump-off questions, suggested by, status.
- **MeetingReview** — chapter id, meeting date, member id, rating,
  comment.
- **BannedMember** — chapter id, member id, reason, banned by (the
  group's record of a suspension; the suspension itself is on the
  member's profile: suspended at, by, from which chapter).
- **Report** — chapter id, reported member, reported by, reason, status.
- **Notification** — member id, type, title, body, link, read.
- **InboxThread / InboxMessage** — member or announcement thread and its
  messages.

## Non-Functional Requirements

- ~100 groups across 30 countries today.
- Up to 5,000 members in a single group's chat; 5–300 in-person
  attendees per meeting.
- 24/7 target, but scheduled daily/weekly maintenance windows and
  occasional outages are explicitly acceptable.
- Low cost and low operational overhead are hard constraints, not
  nice-to-haves — see `PLAN.md` for how the architecture reflects this.

## Implementation Phases

1. **Foundation** — auth, groups, membership, chat.
2. **Meetings** — scheduling, RSVP, weekly topic, attendance reporting.
3. **Insight** — admin analytics, photo collation, expanded audit log.

All three are built. Everything listed above beyond them (email sign-in,
reviews, inbox, notifications, attendance controls, the mobile apps,
translations, the flagged features) came after.

Full detail for each phase lives in `PLAN.md` → Implementation Phases.

## Decisions

1. ✅ Google is the only SSO provider; other providers (e.g. Facebook)
   can be added later. Email + password sign-in sits alongside it.
2. ✅ No content moderation on uploads for MVP — Leaders and Admins are
   trusted, vetted appointees, not open self-service roles.
3. ✅ The first Admin account is seeded manually outside the app, not
   created through any UI flow.
4. ✅ Chat delivery is short polling, not WebSockets — chosen for
   cost/ops simplicity, since even the largest groups are
   announcement-heavy rather than high-frequency chat.
5. ✅ There is a single global Admin tier — no regional or scoped admin
   roles.
6. ✅ Members can send text and emoji in chat, but not images; the
   meeting photo is posted by the Leader as a distinct object, not a
   chat attachment.
7. ✅ Nearest-group suggestion uses browser geolocation matched against
   group city, not a manual-only picker.
8. ✅ The web app is a permanent option for all three roles, not just an
   interim MVP step — native apps are additional clients, not a
   replacement for it.
9. ✅ Phone number + SMS OTP is built as a further sign-in method, but is
   switched off for now (see `PLAN.md` → Stack for how it works, and →
   Risks for SMS cost/deliverability across 30 countries).

See `PLAN.md` → Open Questions for unresolved items.
