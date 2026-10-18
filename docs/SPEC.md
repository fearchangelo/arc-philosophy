# Practical Philosophy Network — Product Spec

_Naming note: the app calls this a **Group**. The codebase, API routes,
and data model still use `Chapter` internally (see `CLAUDE.md`) — this
doc uses the product-facing name throughout except in Data Model below,
which documents the actual entity names._

## Overview

A WhatsApp-and-Meetup hybrid purpose-built for Practical Philosophy
meetup groups: members join a local group, chat with the group, RSVP
to weekly meetings, and see what their group has been up to. Admins get
network-wide visibility across all groups.

## Users & Access Control

- Three tiers: **Admin** (global), **Leader** (per group), **Member**.
- Members sign in one of two ways — both self-service, no password ever
  collected from or known to the user:
  - **Google SSO** (Cognito Hosted UI).
  - **Phone number + SMS one-time code.** The phone number _is_ the
    account identifier (Cognito `Username`); a fresh 6-digit code is
    texted on each sign-in attempt, valid for 5 minutes, up to 3 tries
    before the user has to request a new one. No self-service
    username/password signup exists for either path.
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
- RSVP to meetings.

### Leaders

Everything a Member can do in their own group, plus:

- Edit their group's details (name, location, description, meeting
  address, logo, group photo). Marking a group active/inactive stays
  Admin-only.
- Send and moderate chat: mute an individual Member from posting, or
  toggle the whole group to announcement-only.
- Create and edit meetings, including recurring ones (e.g. "every
  Thursday").
- After a meeting: post the group photo and report the actual attendance
  count (RSVP is known to be unreliable, so this is a separate figure).

### Admins

- Create and edit groups.
- Appoint and remove Leaders (per group).
- Appoint and remove other Admins.
- Publish the global weekly topic.
- View the audit log (admin/leader actions) — visible to Admins only.
- View network-wide analytics.
- Generate the weekly cross-group photo collation.

## Meetings

- Fields: date, time, address, optional recurrence rule (e.g. weekly on a
  given day).
- Members RSVP ahead of time.
- After the meeting, the Leader posts a group photo and reports the
  actual attendance count.
- Attendance controls, all off by default, set per meeting or for a whole
  series: a capacity (Facilitators don't count), a waitlist (spots go to
  the next in line automatically, or a Facilitator picks), an RSVP cutoff
  (hours before the start), a late-cancel window, and a check-in
  checklist. Finishing check-in flags whoever RSVP'd but wasn't checked in
  as a no-show (or excused), and the headcount becomes the attendance.
- Every RSVP change is logged (going, cancelled, waitlist, check-in), so a
  cancellation no longer erases the RSVP. Facilitators/Admins see each
  member's history (late cancels, no-shows, when they tend to cancel) on
  the RSVP list and a per-group reliability report with CSV export.
  Members never see their own record. History starts when this shipped
  (2026-10); nothing before it was kept.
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

- An image + text description, published globally every Sunday and
  auto-posted to every group's chat. An Admin can instead publish a topic
  to selected groups only ("Select groups"); those groups get that topic
  for the week instead of the all-groups one, so two or more distinct
  topics can run the same week.

## Topic Catalog

- A separate, reusable library of discussion topics (name + description),
  independent of the Weekly Topic above — this is a reference list to
  pick from (or add to) when writing a topic, not itself something that
  gets published anywhere. Browsable by Leaders (Facilitators) and
  Admins only; only Admins add to it. A plain Member still sees a
  meeting's own topic details on that meeting's page.
- Each Meeting also carries its own `topic` field (nullable) — a record
  of what was actually discussed, separate from whatever the Weekly
  Topic mechanism published that week.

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
- The backend is built API-first, so native iOS and Android apps become
  additional clients later, without rearchitecting.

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

Full detail for each phase lives in `PLAN.md` → Implementation Phases.

## Decisions

1. ✅ Google is the only SSO provider for MVP; other providers (e.g.
   Facebook) can be added later.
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
9. ✅ Phone number + SMS OTP is a second sign-in method alongside Google,
   with no password ever collected from the user (see `PLAN.md` → Stack
   for how this is implemented, and → Risks for SMS deliverability/cost
   considerations across 30 countries).

See `PLAN.md` → Open Questions for unresolved items.
