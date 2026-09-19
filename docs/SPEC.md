# Practical Philosophy Network — Product Spec

## Overview

A WhatsApp-and-Meetup hybrid purpose-built for Practical Philosophy
meetup chapters: members join a local chapter, chat with the group, RSVP
to weekly meetings, and see what their chapter has been up to. Admins get
network-wide visibility across all chapters.

## Users & Access Control

- Three tiers: **Admin** (global), **Leader** (per chapter), **Member**.
- Members sign in one of two ways — both self-service, no password ever
  collected from or known to the user:
  - **Google SSO** (Cognito Hosted UI).
  - **Phone number + SMS one-time code.** The phone number *is* the
    account identifier (Cognito `Username`); a fresh 6-digit code is
    texted on each sign-in attempt, valid for 5 minutes, up to 3 tries
    before the user has to request a new one. No self-service
    username/password signup exists for either path.
- No self-service signup for Leaders/Admins — those are appointments made
  by an Admin.
- There is a single global Admin tier (no regional/scoped admins). **The
  first Admin account is seeded manually during setup, not created
  through the app.**

## Chapters

- Usually one per city. ~100 chapters today, across 30 countries.
- Fields: name, city, logo, group photo, preferred language, timezone,
  and a chat-enabled/announcement-only toggle (set by Leader or Admin).
- When browsing chapters to join, a Member is suggested the chapter
  nearest to them, using browser geolocation matched against each
  chapter's city.

## Roles & Permissions

### Members

- Sign in, browse chapters (with nearest-chapter suggestion), join one.
- Send chat messages (text + emoji) if the chapter's chat is open.
- Self-mute: hide messages from all other Members, keeping only
  Leader/Admin messages visible.
- RSVP to meetings.

### Leaders

Everything a Member can do in their own chapter, plus:

- Send and moderate chat: mute an individual Member from posting, or
  toggle the whole chapter to announcement-only.
- Create and edit meetings, including recurring ones (e.g. "every
  Thursday").
- Override the weekly global topic with their own topic for their
  chapter.
- After a meeting: post the group photo and report the actual attendance
  count (RSVP is known to be unreliable, so this is a separate figure).

### Admins

- Create and edit chapters.
- Appoint and remove Leaders (per chapter).
- Appoint and remove other Admins.
- Publish the global weekly topic.
- View the audit log (admin/leader actions) — visible to Admins only.
- View network-wide analytics.
- Generate the weekly cross-chapter photo collation.

## Meetings

- Fields: date, time, address, optional recurrence rule (e.g. weekly on a
  given day).
- Members RSVP ahead of time.
- After the meeting, the Leader posts a group photo and reports the
  actual attendance count.

## Chat

- Near-real-time via short polling — **not** WebSockets. A deliberate
  cost/ops tradeoff: see `PLAN.md` → Stack.
- Text and emoji only. Members cannot send images (Leaders post the
  meeting photo separately, not as a chat attachment).
- A Member can self-mute all non-Leader/Admin messages.
- A Leader/Admin can mute a specific Member, stopping them from posting.
- A Leader/Admin can set the whole chapter to announcement-only, where
  only Leaders/Admins can post — intended for very large chapters (up to
  5,000 members) where open chat doesn't scale well.

## Weekly Topic

- An image + text description, published globally every Sunday and
  auto-posted to every chapter's chat.
- A Leader can override it with their own topic for their chapter,
  instead of the global default.

## Topic Catalog

- A separate, reusable library of discussion topics (name + description),
  independent of the Weekly Topic above — this is a reference list to
  pick from (or add to) when writing a topic, not itself something that
  gets published anywhere. Readable by any signed-in Member; only Admins
  add to it.
- Each Meeting also carries its own `topic` field (nullable) — a record
  of what was actually discussed, separate from whatever the Weekly
  Topic mechanism published that week.

## Audit Log

- Every Admin and Leader action is logged (e.g. chapter edits, Leader/Admin
  appointments, mutes, chat-mode toggles, topic overrides).
- Visible only to Admins.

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
- **ChatMessage** — chapter id, sender id, text, timestamp.
- **WeeklyTopic** — week id, image, text, and (optionally) a chapter id
  for an override.
- **AuditLogEntry** — actor id, action, target, timestamp.

## Non-Functional Requirements

- ~100 chapters across 30 countries today.
- Up to 5,000 members in a single chapter's chat; 5–300 in-person
  attendees per meeting.
- 24/7 target, but scheduled daily/weekly maintenance windows and
  occasional outages are explicitly acceptable.
- Low cost and low operational overhead are hard constraints, not
  nice-to-haves — see `PLAN.md` for how the architecture reflects this.

## Implementation Phases

1. **Foundation** — auth, chapters, membership, chat.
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
   cost/ops simplicity, since even the largest chapters are
   announcement-heavy rather than high-frequency chat.
5. ✅ There is a single global Admin tier — no regional or scoped admin
   roles.
6. ✅ Members can send text and emoji in chat, but not images; the
   meeting photo is posted by the Leader as a distinct object, not a
   chat attachment.
7. ✅ Nearest-chapter suggestion uses browser geolocation matched against
   chapter city, not a manual-only picker.
8. ✅ The web app is a permanent option for all three roles, not just an
   interim MVP step — native apps are additional clients, not a
   replacement for it.
9. ✅ Phone number + SMS OTP is a second sign-in method alongside Google,
   with no password ever collected from the user (see `PLAN.md` → Stack
   for how this is implemented, and → Risks for SMS deliverability/cost
   considerations across 30 countries).

See `PLAN.md` → Open Questions for unresolved items.
