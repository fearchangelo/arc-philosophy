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
  /** Denormalized at write time so read-side self-mute filtering (SPEC.md
   *  "Chat") needs no per-message membership lookup. */
  senderRole: SenderRole;
  text: string;
  sentAt: string;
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
   *  when intervalWeeks > 1 (see occurrences.ts's matchesRecurrence). */
  startDate?: string;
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
  createdAt: string;
}

/** A meeting occurrence that hasn't been RSVP'd/reported on yet, so it has
 *  no DynamoDB item of its own - computed by occurrences.ts. */
export type VirtualMeeting = Pick<Meeting, "chapterId" | "date" | "time" | "address"> & {
  source: "recurring";
  materialized: false;
};

export type MeetingOrVirtual = (Meeting & { materialized: true }) | VirtualMeeting;

// A reusable library of discussion topics (name + description), separate
// from WeeklyTopic/TopicOverride above (which are about what's live *this*
// week). Lets an Admin/Leader pick from - or grow - an established set of
// topics instead of typing one from scratch every time.
export interface TopicCatalogEntry {
  slug: string;
  name: string;
  description: string;
  imageUrl: string | null;
  /** A handful of discussion-starter questions as free text (one long
   *  field, not a structured list - matches how description is already a
   *  single free-text field) - shown alongside the topic to help a
   *  chapter's discussion get going. */
  jumpOffQuestions: string | null;
  createdAt: string;
}

export interface Rsvp {
  chapterId: string;
  date: string;
  userId: string;
  rsvpAt: string;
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
  description: string | null;
  jumpOffQuestions: string | null;
  publishedBy: string;
  publishedAt: string;
}

export interface TopicOverride {
  chapterId: string;
  weekId: string;
  imageUrl: string;
  text: string;
  description: string | null;
  jumpOffQuestions: string | null;
  setBy: string;
  setAt: string;
}

/** What a chapter's chat actually shows for the current week - a Leader's
 *  override if they set one, otherwise the global directive.
 *  description/jumpOffQuestions are snapshotted onto WeeklyTopic/
 *  TopicOverride at publish time (topic-catalog.ts's TopicCatalogEntry is
 *  the only other place they live) rather than looked up by matching
 *  `text` against the catalog here - that would silently break for any
 *  Leader/Admin who edited the text after picking a catalog entry, or who
 *  never picked one at all. */
export interface EffectiveTopic {
  weekId: string;
  imageUrl: string;
  text: string;
  description: string | null;
  jumpOffQuestions: string | null;
  source: "override" | "global";
}
