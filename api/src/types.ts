import type { ClientPlatform } from "./lib/client-platform.js";

// Backlog features (docs/BACKLOG.md) built but off by default - an Admin
// flips each on independently via GET/PUT /admin/feature-flags
// (AdminFeatureFlags.tsx). A key missing from the stored record (e.g. a
// flag added after some chapters' rows were last written) defaults to
// false, never to "on" - see flags/repo.ts's getFlags.
export const FEATURE_FLAG_KEYS = [
  "donations",
  "topicSuggestions",
  "meetingInstructions",
  "reporting",
] as const;
export type FeatureFlagKey = (typeof FEATURE_FLAG_KEYS)[number];
export type FeatureFlags = Record<FeatureFlagKey, boolean>;

export type Role = "member" | "leader";
export type SenderRole = Role | "admin";
export type ChapterMode = "open" | "announcement-only";
// Distinct from ChapterMode: mode is about chat behavior, status is about
// whether this chapter is a going concern at all (e.g. one that's quietly
// stopped meeting) - an Admin-only toggle, sorted/filtered on in the
// Chapters directory (ChapterDirectory.tsx).
export type ChapterStatus = "active" | "inactive";

// A user's own registration/display info, independent of any chapter
// membership - a member belongs to one or more chapters, but has exactly
// one profile. All fields optional: unset means "derive from the JWT
// claims instead" (see handler.ts's GET /me/profile) rather than a broken
// lookup - true for a brand-new account that hasn't completed
// registration yet.
export interface UserProfile {
  userId: string;
  firstName?: string;
  lastName?: string;
  /** Computed from firstName/lastName at write time (PUT /me/profile) -
   *  kept as its own stored field (rather than joined on every read)
   *  since it's what chat/roster/reviews actually consume (ChatMessage.
   *  senderName, Membership.userName, MeetingReview.userName), and those
   *  call sites shouldn't need to change just because the profile form
   *  now collects first/last name separately. */
  displayName?: string;
  /** Self-reported - the only source of a real email for a phone/OTP
   *  account (see start-phone-signin.ts; Cognito's own "email" attribute
   *  for those is a synthetic, non-deliverable placeholder). For a Google
   *  account this defaults to the claims' email until edited. Admin-only
   *  visibility (GET /admin/users) - never included in anything a Member/
   *  Leader can see (chat, roster, reviews all use displayName only). */
  email?: string;
  profilePictureUrl?: string;
  /** Admin-set (PUT /admin/users/{sub}/test-new-user), not self-editable.
   *  Setting this true is a real reset - every chapter membership and
   *  upcoming RSVP this account has is deleted right then, same as a
   *  Member leaving each of them - not a display-only filter, so this
   *  flag mostly just records that it happened / lets an Admin trigger it
   *  again. See handler.ts's resetToNewUser. */
  testNewUser?: boolean;
  /** When this user first saw Home's "Get Started" checklist with all
   *  four steps done (POST /me/onboarding-complete). Home shows the
   *  completed checklist that one time and never again after. Cleared by
   *  the Admin "test as new user" reset. */
  onboardingCompletedAt?: string;
  /** When this user finished (or skipped) the three intro screens shown
   *  on first opening the app (web IntroOnboarding.tsx, POST
   *  /me/intro-seen). Unset = show them once. Cleared by the Admin "test
   *  as new user" reset. */
  introSeenAt?: string;
  /** Roughly when this account last used the app - refreshed at most
   *  hourly by handler.ts's resolveIdentity. Drives the "members active /
   *  inactive" audiences of a Facilitator's announcement. Unset for
   *  anyone who hasn't used the app since it started being recorded. */
  lastActiveAt?: string;
  /** The first time this account called the API (profile/repo.ts's
   *  markFirstSeen) - what the "user.signup" activity entry hangs off.
   *  Accounts that predate it get it stamped on their next request. */
  firstSeenAt?: string;
  /** Where this account signed up - the app it made its first request
   *  from (lib/client-platform.ts). Accounts from before this was tracked
   *  were filled in by hand. */
  signUpPlatform?: ClientPlatform;
  /** The app's UI language this user picked (web/src/i18n - one of
   *  i18n/og.ts's OG_LANGUAGES), so it follows them to every device.
   *  Unset until they first choose one. */
  language?: string;
  /** Set when a Facilitator/Admin suspends this account (POST
   *  .../members/{userId}/ban) - network-wide: from then on the account
   *  can only sign in, edit this profile, and export or delete its data
   *  (handler.ts's SUSPENDED_ALLOWED). Cleared when an Admin lifts it. */
  suspendedAt?: string;
  suspendedBy?: string;
  /** The group the suspension was made from. */
  suspendedFromChapterId?: string;
}

export interface Chapter {
  id: string;
  name: string;
  city: string;
  /** Optional - not every country subdivides this way. Null until an
   *  Admin sets it via EditChapter.tsx, same as defaultMeetingAddress/
   *  meetingInstructions/description below. */
  stateProvince: string | null;
  country: string;
  language: string;
  timezone: string;
  logoUrl: string | null;
  groupPhotoUrl: string | null;
  /** Used for nearest-chapter suggestion (see docs/PLAN.md's Stack section). */
  lat: number;
  lng: number;
  mode: ChapterMode;
  createdAt: string;
  /** Denormalized join/leave counter (chapters/repo.ts's adjustMemberCount) -
   *  kept in sync by joinChapter/leaveChapter rather than computed by
   *  counting MEMBER# rows on every listChapters() call, which was one
   *  DynamoDB Query per chapter on every page load. Chapters created
   *  before this field existed need scripts/backfill-member-counts.ts run
   *  once against them. */
  memberCount: number;
  /** Admin-only, defaults to "active" at creation - see ChapterStatus.
   *  Chapters created before this field existed need
   *  scripts/backfill-chapter-status.ts run once against them. */
  status: ChapterStatus;
  /** Pre-fills MeetingsPanel.tsx's address field for both the recurring and
   *  one-off meeting forms, so a Leader doesn't retype the same address
   *  every time - optional, null until an Admin sets it via
   *  EditChapter.tsx. Not part of ChapterSummary (like logoUrl/
   *  groupPhotoUrl, this is chapter-detail-level, not directory-listing
   *  data). */
  defaultMeetingAddress: string | null;
  /** Free text shown alongside the address (e.g. "Ring unit 4B", "Enter
   *  through the back door") - meaningful only together with an address,
   *  but stored independently so clearing one doesn't require clearing
   *  the other. */
  meetingInstructions: string | null;
  /** Shown on the chapter's own page (and to a signed-in non-member
   *  previewing it before joining) - optional, null until an Admin sets
   *  it via EditChapter.tsx. */
  description: string | null;
  /** A Zeffy campaign/form URL (https://www.zeffy.com/...) - Zeffy takes
   *  no platform cut and is a no-code embed/link product, so this is the
   *  entire "integration": no API keys, webhooks, or stored transaction
   *  data on our side. Shown as a "Donate" link on the chapter page only
   *  when the "donations" feature flag is on AND this is set - see
   *  ChapterChat.tsx. Null until an Admin sets it via EditChapter.tsx. */
  donationUrl: string | null;
}

/** Directory listing shape - a denormalized subset of Chapter, see chapters/repo.ts.
 *  distanceKm is computed at read time in listChapters(); memberCount and
 *  status are stored on the directory item itself (see Chapter.memberCount/
 *  status above) and kept in sync in the same write as the Chapter's own
 *  copy - createdAt is written once at creation and never edited, so
 *  there's no sync-drift risk carrying it over unchanged. */
export type ChapterSummary = Pick<
  Chapter,
  "id" | "name" | "city" | "country" | "lat" | "lng" | "memberCount" | "createdAt" | "status"
> & { distanceKm?: number };

export interface Membership {
  chapterId: string;
  userId: string;
  /** Denormalized at join time from the joiner's own JWT claims (same
   *  pattern as ChatMessage.senderName), and kept in sync afterward
   *  whenever the member edits their Profile (see membership-repo.ts's
   *  syncProfileToMemberships) - lets the member list show a real name
   *  and photo without a per-member profile lookup. Memberships written
   *  before this field existed won't have it (undefined, not backfilled). */
  userName?: string;
  /** Same denormalization as userName, from UserProfile.profilePictureUrl. */
  profilePictureUrl?: string;
  role: Role;
  mutedByLeader: boolean;
  selfMuted: boolean;
  joinedAt: string;
  /** Incremented once per meeting the first time this member submits a
   *  review for it (MeetingReview below) - a review is this app's only
   *  attendance signal, since RSVP is known to be unreliable (SPEC.md's
   *  Meetings section) and there's no separate per-member check-in flow. */
  meetingsAttended?: number;
}

export interface ChatMessage {
  chapterId: string;
  id: string;
  senderId: string;
  /** Denormalized at write time, from the sender's own JWT claims - so
   *  the web app can show "Alex Example" instead of a raw Cognito
   *  sub, without a separate per-message profile lookup. Falls back to a
   *  generic label for phone/OTP accounts, which have no name claim. */
  senderName: string;
  /** Same denormalization as senderName, from the sender's own resolved
   *  identity (handler.ts's resolveIdentity) - null for a message sent
   *  before this field existed, or by a sender who's never set/had a
   *  photo. */
  senderProfilePictureUrl: string | null;
  /** Denormalized at write time so read-side self-mute filtering (SPEC.md
   *  "Chat") needs no per-message membership lookup. */
  senderRole: SenderRole;
  text: string;
  sentAt: string;
  /** Set when a Facilitator/Admin deleted it - the item keeps its text
   *  and author, but chat/repo.ts's redactDeleted strips both before it
   *  reaches any client. */
  deletedAt?: string;
  deletedBy?: string;
  /** Deleted by its own sender - hidden from everyone, not replaced with
   *  the moderator placeholder. */
  deletedByAuthor?: boolean;
  /** Set when its sender edited it; each earlier wording is kept in
   *  editHistory, which is never sent to a client. */
  editedAt?: string;
  editHistory?: string[];
  /** On the wire only, in place of deletedAt/deletedBy: `removed` means
   *  drop it entirely (its author deleted it). */
  deleted?: boolean;
  removed?: boolean;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  action: string;
  target: string;
  at: string;
}

/** At most one recurring series per chapter for Phase 2 (SPEC.md's Meetings
 *  section: "e.g. every Thursday") - multiple concurrent series is a
 *  hypothetical Phase 3+ need, not a stated one. */
export interface RecurrenceRule {
  chapterId: string;
  dayOfWeek: number; // 0 = Sunday .. 6 = Saturday
  time: string; // "HH:mm", interpreted in the chapter's timezone
  address: string;
  /** 1 = every week, 2 = every 2 weeks, 4 = every month (interval-based -
   *  every 4 weeks from `startDate`, not the calendar month). Rules written
   *  before this field existed have none - treated as 1 everywhere it's
   *  read, since weekly recurrence needs no anchor. */
  intervalWeeks?: number;
  /** YYYY-MM-DD anchor date `intervalWeeks` counts from - only meaningful
   *  when intervalWeeks > 1, or when alternateDayOfWeek is set (see
   *  occurrences.ts's matchesRecurrence). */
  startDate?: string;
  /** App Notes: "alternating Tuesdays and Wednesdays at 7pm" - a second
   *  weekday the meeting alternates onto every other week, instead of
   *  always landing on `dayOfWeek`. The calendar week containing
   *  `startDate` uses `dayOfWeek`; the next uses this; and so on. Ignored
   *  when unset (the plain single-weekday/intervalWeeks case), and
   *  mutually exclusive with intervalWeeks > 1 in practice - alternating
   *  two days within a week and skipping whole weeks aren't combined. */
  alternateDayOfWeek?: number | null;
  /** Inherited by each occurrence's Meeting.instructions once it
   *  materializes - see that field's comment. */
  instructions?: string | null;
  /** Spots/waitlist/check-in for every occurrence that has no settings
   *  of its own - see meetings/rsvp-settings.ts's effectiveRsvpSettings.
   *  Unset = everything off. */
  rsvpSettings?: RsvpSettings | null;
}

// A meeting's attendance controls (RsvpQueue/CheckIn screens), all off by
// default (meetings/rsvp-settings.ts's DEFAULT_RSVP_SETTINGS).
export interface RsvpSettings {
  /** Max members going, Facilitators not counted. null = unlimited. */
  capacity: number | null;
  /** When full, new RSVPs join a waitlist instead of being refused. */
  waitlist: boolean;
  /** A freed spot goes to the first person on the waitlist automatically
   *  (until RSVPs close); otherwise a Facilitator picks who gets it. */
  autoPromote: boolean;
  /** New RSVPs stop this many hours before the start. null = until it
   *  starts. */
  closeHoursBefore: number | null;
  /** A cancel within this many hours of the start counts as late in the
   *  member's history (never shown to the member). */
  lateCancelHours: number;
  /** Facilitators tick people off at the meeting; whoever's left can be
   *  flagged as a no-show. */
  checkIn: boolean;
}

// Append-only - every change to someone's RSVP for a meeting, so a
// cancellation no longer erases that they'd RSVP'd (or when).
// PK=CHAPTER#<id>, SK=RSVPLOG#<userId>#<at>#<date> (meetings/rsvp-tracking.ts).
export type RsvpAction =
  | "going"
  | "cancelled"
  | "waitlisted"
  | "left_waitlist"
  | "promoted"
  /** A Facilitator took them off the meeting (going or waitlist). */
  | "removed"
  /** A Facilitator moved them from going to the waitlist. */
  | "moved_to_waitlist"
  | "checked_in"
  | "no_show"
  | "excused";

export interface RsvpLogEntry {
  chapterId: string;
  date: string;
  userId: string;
  action: RsvpAction;
  at: string;
  /** Hours from `at` to the meeting's start, at the time it happened -
   *  null when the meeting's start couldn't be resolved. */
  hoursBefore: number | null;
  /** cancelled only: inside that meeting's lateCancelHours. */
  late?: boolean;
  /** Who did it, when it wasn't the member themselves (a Facilitator
   *  promoting from the waitlist, removing or waitlisting someone, or
   *  checking them in). */
  by?: string;
}

// PK=CHAPTER#<id>, SK=MEETING#<date>#WAITLIST#<userId> - deliberately not
// an Rsvp: every existing RSVP reader (counts, reminders, notifications)
// means "going", and stays that way.
export interface WaitlistEntry {
  chapterId: string;
  date: string;
  userId: string;
  joinedAt: string;
}

export type CheckInStatus = "here" | "no_show" | "excused";

// PK=CHAPTER#<id>, SK=MEETING#<date>#CHECKIN#<userId>
export interface CheckIn {
  chapterId: string;
  date: string;
  userId: string;
  status: CheckInStatus;
  at: string;
  by: string;
}

// A group's saved venues (LocationPicker.tsx) - picking one fills a
// meeting's, series' or the group's default address. A meeting keeps its
// own copy of the address, so editing or removing a saved location never
// rewrites meetings already scheduled there.
// PK=CHAPTER#<id>, SK=LOCATION#<id>
export interface MeetingLocation {
  id: string;
  chapterId: string;
  name: string;
  address: string;
  createdAt: string;
  updatedAt: string;
}

export type MeetingSource = "manual" | "recurring";

export interface Meeting {
  chapterId: string;
  /** ISO date, YYYY-MM-DD - also the sort key suffix, so one meeting per
   *  chapter per day. */
  date: string;
  time: string;
  address: string;
  source: MeetingSource;
  /** Leader-reported count, separate from RSVPs because RSVP data is known
   *  to be unreliable (SPEC.md's Meetings section). */
  attendanceCount: number | null;
  photoUrl: string | null;
  /** What was actually discussed - independent of the live WeeklyTopic
   *  publish/override flow (topics/repo.ts), which is about the *current*
   *  week only. Set at creation (e.g. bulk-imported history) or left null
   *  for a meeting nobody's recorded a topic for. */
  topic: string | null;
  /** Feature-flagged ("meetingInstructions") richer per-meeting guidance
   *  beyond Chapter.meetingInstructions' address-only hint (e.g. "bring a
   *  copy of the reading", "we're in the back room this week"). Set at
   *  creation for a one-off meeting, or inherited from RecurrenceRule.
   *  instructions when a recurring occurrence materializes. */
  instructions: string | null;
  /** "canceled" is a Leader/Admin action (handler.ts's DELETE .../meetings/
   *  {date}) - the item is kept, not removed, so a direct link (e.g. from
   *  the meeting_canceled notification it triggers) still resolves to a
   *  page saying so, instead of a bare 404. Excluded from
   *  listUpcomingMeetings/listPastMeetings, so it stops appearing in any
   *  list a Member would browse. Items written before this field existed
   *  have none - treated as "scheduled" everywhere it's read. */
  status: "scheduled" | "canceled";
  /** Set on the old date's item when a Leader moved the meeting to another
   *  date (meetings/repo.ts's moveMeeting) - status is then "canceled",
   *  and its page links on to this date. */
  movedTo?: string;
  /** This one meeting's own picture (EditMeeting.tsx), shown instead of
   *  the group photo on its page and link preview. Unset for most. */
  imageUrl?: string | null;
  /** This meeting's own spots/waitlist/check-in - overrides its series'
   *  (RecurrenceRule.rsvpSettings). Unset for most. */
  rsvpSettings?: RsvpSettings | null;
  /** When a Facilitator finished check-in (POST .../check-in/finish). */
  checkInFinishedAt?: string;
  createdAt: string;
}

/** A meeting occurrence that hasn't been RSVP'd/reported on yet, so it has
 *  no DynamoDB item of its own - computed by occurrences.ts. Always
 *  "scheduled": a virtual occurrence with no item can't have been
 *  canceled (cancelMeeting requires an existing materialized item). */
export type VirtualMeeting = Pick<
  Meeting,
  "chapterId" | "date" | "time" | "address" | "instructions"
> & {
  source: "recurring";
  materialized: false;
  status: "scheduled";
};

export type MeetingOrVirtual = (Meeting & { materialized: true }) | VirtualMeeting;

// A reusable library of discussion topics (name, image, questions), separate
// from WeeklyTopic/TopicOverride above (which are about what's live *this*
// week). Lets an Admin/Leader pick from - or grow - an established set of
// topics instead of typing one from scratch every time.
export interface TopicCatalogEntry {
  slug: string;
  name: string;
  imageUrl: string | null;
  /** A handful of discussion-starter questions as free text (one long
   *  field, not a structured list) - shown alongside the topic to help a
   *  chapter's discussion get going. English/default - see
   *  jumpOffQuestionsEs/Fr for translations of this same list, not a
   *  separate catalog entry, so a topic with 1+ translations is still one
   *  entity with a language toggle in the UI rather than several. */
  jumpOffQuestions: string | null;
  jumpOffQuestionsEs: string | null;
  jumpOffQuestionsFr: string | null;
  createdAt: string;
}

// A member's "Not going" answer to a meeting (RSVP No). Kept apart from
// Rsvp so every RSVP reader still means "going"; RSVPing Yes clears it.
// PK=CHAPTER#<id>, SK=MEETING#<date>#DECLINE#<userId> (meetings/rsvp-tracking.ts).
export interface RsvpDecline {
  chapterId: string;
  date: string;
  userId: string;
  declinedAt: string;
}

export interface Rsvp {
  chapterId: string;
  date: string;
  userId: string;
  rsvpAt: string;
  /** This person facilitates (Leads) the meeting's group, so they always
   *  count as attending - meetings/repo.ts adds them to every meeting's
   *  RSVPs whether or not they RSVP'd themselves (rsvpAt "" when they
   *  didn't). Never stored. */
  facilitator?: boolean;
}

// A member's own review of a meeting they say they attended - this app's
// only attendance signal (see Membership.meetingsAttended above). One per
// (chapterId, date, userId): resubmitting updates rating/comment in place
// rather than creating a second review, and doesn't double-count
// attendance.
export interface MeetingReview {
  chapterId: string;
  date: string;
  userId: string;
  /** Denormalized at submit time, same as ChatMessage.senderName - shown
   *  alongside the comment, which is visible to the whole chapter. */
  userName: string;
  rating: 1 | 2 | 3 | 4 | 5;
  comment: string;
  createdAt: string;
  updatedAt: string;
}

export interface WeeklyTopic {
  weekId: string;
  imageUrl: string;
  text: string;
  /** Snapshotted from the chosen topic-catalog.ts entry at publish time
   *  (null for a free-typed topic with no catalog entry) - see
   *  EffectiveTopic below for why this is captured here rather than
   *  looked up by name at read time. */
  jumpOffQuestions: string | null;
  publishedBy: string;
  publishedAt: string;
}

export interface TopicOverride {
  chapterId: string;
  weekId: string;
  imageUrl: string;
  text: string;
  jumpOffQuestions: string | null;
  setBy: string;
  setAt: string;
}

/** What a chapter's chat actually shows for the current week - a Leader's
 *  override if they set one, otherwise the global directive.
 *  jumpOffQuestions are snapshotted onto WeeklyTopic/
 *  TopicOverride at publish time (topic-catalog.ts's TopicCatalogEntry is
 *  the only other place they live) rather than looked up by matching
 *  `text` against the catalog here - that would silently break for any
 *  Leader/Admin who edited the text after picking a catalog entry, or who
 *  never picked one at all. */
export interface EffectiveTopic {
  weekId: string;
  imageUrl: string;
  text: string;
  jumpOffQuestions: string | null;
  source: "override" | "global";
}

// Feature-flagged ("topicSuggestions"): a Member proposes a topic for the
// shared TopicCatalogEntry library rather than only Admins typing one in
// directly. Global, not per-chapter - it feeds the same network-wide
// catalog every Leader already picks from.
export type TopicSuggestionStatus = "pending" | "approved" | "rejected";

export interface TopicSuggestion {
  id: string;
  name: string;
  jumpOffQuestions: string | null;
  suggestedBy: string;
  suggestedByName: string;
  status: TopicSuggestionStatus;
  /** Set only once approved - the TopicCatalogEntry.slug this suggestion
   *  became (topic-catalog/repo.ts's createTopic), so the review screen
   *  can link straight to it. */
  approvedSlug: string | null;
  createdAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
}

// A Leader/Admin's stronger alternative to mute (SPEC.md's Chat): the
// member is removed from the group and can't rejoin it, and their whole
// account is suspended (UserProfile.suspendedAt) - they can still sign in
// to edit their profile and export or delete their data, nothing else.
// This record is the group's own list of who was suspended from it, and
// why; an Admin lifting it also lifts the account's suspension.
export interface BannedMember {
  chapterId: string;
  userId: string;
  userName: string;
  reason: string | null;
  bannedBy: string;
  bannedAt: string;
}

// Feature-flagged ("reporting"): any Member can flag another Member for
// Leader/Admin attention - the counterpart to mute/ban, which only a
// Leader/Admin can act on directly. Per chapter (like the member roster
// and RSVP list), reviewed by that chapter's own Leaders/Admins - not a
// network-wide queue.
export type ReportStatus = "open" | "resolved";

export interface Report {
  id: string;
  chapterId: string;
  reportedUserId: string;
  reportedUserName: string;
  reportedBy: string;
  reportedByName: string;
  reason: string;
  status: ReportStatus;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
}

// A per-user inbox (notifications/repo.ts) - not feature-flagged, unlike
// the backlog items above, since this is base functionality rather than
// an experimental opt-in. Producers: an Admin appointing a Leader/Admin
// (handler.ts's PUT routes), the daily meeting-reminder job (jobs/send-
// meeting-reminders.ts), and a Leader/Admin canceling or editing a
// meeting's time/address (handler.ts's DELETE/PUT .../meetings/{date},
// fanned out to every RSVP'd member) - `id` doubles as the DynamoDB SK
// suffix, and for "meeting_reminder" is deterministic
// (meeting-reminder-<chapterId>-<date>) so the same person is never
// reminded about the same meeting twice, even across job reruns. The
// cancel/change notifications aren't deduplicated the same way - each is
// a direct, one-off Leader/Admin action, not a rerunnable job.
export type NotificationType =
  | "role_elevated"
  | "meeting_reminder"
  | "meeting_today"
  | "meeting_canceled"
  | "meeting_changed"
  | "waitlist_promoted"
  /** A Facilitator took them off a meeting (link = that meeting) or off
   *  all of the group's upcoming ones (link = the group's meetings). */
  | "rsvp_removed"
  | "rsvp_waitlisted";

export interface Notification {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string | null;
  link: string | null;
  read: boolean;
  createdAt: string;
}

// Direct messages (inbox/repo.ts, web Inbox.tsx). Two kinds of thread:
// "member" - one Member's ongoing conversation with their group's
// Facilitators (feedback/questions), id m-<chapterId>-<memberId>; and
// "announcement" - a Facilitator's message to some or all of the group's
// members (ContactMembers.tsx), id a-<ulid>. Since 2026-12 an announcement
// also lands in each recipient's own "member" conversation, so it's one
// conversation per person (like Meetup) - the announcement thread itself
// is only the sender's "Sent" record.
// PK=THREAD#<id>, SK=META.
export type InboxThreadKind = "member" | "announcement";

export interface InboxThread {
  id: string;
  kind: InboxThreadKind;
  chapterId: string;
  chapterName: string;
  subject: string;
  /** member threads: whose conversation it is. */
  memberId?: string;
  memberName?: string;
  createdBy: string;
  createdAt: string;
  /** announcements: how many people it went to. */
  recipientCount?: number;
  /** announcements: who it went to - shown to the sender, each linking to
   *  that person's own conversation (where a copy of it also lands).
   *  Unset on announcements sent before this existed. */
  recipients?: InboxRecipient[];
}

export interface InboxRecipient {
  userId: string;
  name: string;
}

// PK=THREAD#<id>, SK=MESSAGE#<ulid>.
export interface InboxMessage {
  id: string;
  threadId: string;
  chapterId: string;
  senderId: string;
  senderName: string;
  senderProfilePictureUrl: string | null;
  senderRole: SenderRole;
  /** Markdown. Empty once deleted. */
  body: string;
  sentAt: string;
  /** The subject it was sent with (an announcement, or a Member's first
   *  message) - conversations are one per person, so subjects live on
   *  messages, not on the conversation. */
  subject?: string;
  /** A copy of this announcement thread's message, delivered into the
   *  recipient's own conversation (inbox/send.ts's sendAnnouncement) -
   *  same message id in both threads, so editing/deleting the original
   *  reaches every copy. */
  announcementId?: string;
  editedAt?: string;
  /** Deleted by its sender - kept as a placeholder ("Message deleted"). */
  deleted?: boolean;
}

// One per participant per thread - the Inbox list and its unread badge.
// PK=USER#<userId>, SK=INBOX#<threadId>.
export interface InboxEntry {
  userId: string;
  threadId: string;
  kind: InboxThreadKind;
  chapterId: string;
  chapterName: string;
  subject: string;
  /** Who the thread is with, from this user's side: the Member's name for
   *  a Facilitator, the group's name for the Member. */
  withName: string;
  lastSnippet: string;
  lastSenderName: string;
  lastAt: string;
  /** The last message was deleted - lastSnippet is empty. */
  lastDeleted?: boolean;
  unread: boolean;
  /** This user sent the announcement (shown as "Sent"). */
  sent?: boolean;
  recipientCount?: number;
}

// Who a Facilitator's announcement goes to (ContactMembers.tsx).
export type AnnouncementAudience =
  | { type: "all" }
  | { type: "leadership" }
  | { type: "custom"; userIds: string[] }
  | { type: "active"; days: number }
  | { type: "inactive"; days: number }
  | { type: "rsvp"; date: string; statuses: Array<"yes" | "no" | "waitlist" | "none"> };
