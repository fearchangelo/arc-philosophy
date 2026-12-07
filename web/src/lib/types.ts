// Mirrors api/src/types.ts - kept as a separate copy for now rather than a
// shared workspace package (see docs/PLAN.md's Repo Structure: revisit once
// this duplication actually starts hurting, likely Phase 2).

export type ChapterMode = "open" | "announcement-only";
export type ChapterStatus = "active" | "inactive";

export const FEATURE_FLAG_KEYS = [
  "donations",
  "topicSuggestions",
  "meetingInstructions",
  "reporting",
] as const;
export type FeatureFlagKey = (typeof FEATURE_FLAG_KEYS)[number];
export type FeatureFlags = Record<FeatureFlagKey, boolean>;

export interface UserProfile {
  userId: string;
  firstName: string;
  lastName: string;
  displayName: string;
  /** Self-reported - see api/src/types.ts's UserProfile.email. Own-profile
   *  only (GET /me/profile) - never appears on anything a Member/Leader
   *  can see about someone else. */
  email: string;
  /** Read-only - a phone/OTP account's sign-in identity, null for a
   *  Google account. */
  phone: string | null;
  profilePictureUrl: string | null;
  hasCustomDisplayName: boolean;
  /** Home's "Get Started" checklist has already been seen with all four
   *  steps done - it doesn't show again. */
  onboardingDone: boolean;
  /** The first-open intro screens were seen (IntroOnboarding.tsx). */
  introSeen?: boolean;
  /** The app language they picked (i18n), null until they choose one -
   *  lib/languagePreference.ts applies it on every device. */
  language: string | null;
  /** A Facilitator/Admin suspended this account - the app shows only the
   *  suspended screen, Profile and the legal pages (lib/suspension.ts). */
  suspended?: boolean;
}

// GET /admin/users (no email param) - the User Management screen's roster,
// distinct from UserProfile (this app's own Profile.tsx data) since it
// comes straight from Cognito and covers every account, not just the
// caller's own.
// GET /admin/users/{sub} - everything an Admin sees about one member
// (AdminMemberDetails.tsx).
export interface AdminMemberDetail {
  user: AdminUserSummary;
  groups: Array<{
    chapterId: string;
    chapterName: string;
    country: string;
    city: string;
    role: "member" | "leader";
    joinedAt: string;
  }>;
  upcoming: Array<{
    chapterId: string;
    chapterName: string;
    country: string;
    date: string;
    time: string;
    address: string;
    facilitating: boolean;
  }>;
  past: Array<{
    chapterId: string;
    chapterName: string;
    country: string;
    date: string;
    time: string;
    attendanceCount: number | null;
  }>;
}

// GET /chapters/{chapterId}/facilitators - public-facing, so name only as
// "First L." plus photo (FacilitatorsPanel.tsx).
export interface Facilitator {
  userId: string;
  userName: string;
  profilePictureUrl: string | null;
}

export interface AdminUserSummary {
  sub: string;
  email: string;
  phone: string;
  displayName: string;
  profilePictureUrl: string | null;
  isAdmin: boolean;
  isLeader: boolean;
  testNewUser: boolean;
  createdAt: string;
  /** Which app the account signed up from - null if never recorded. */
  signUpPlatform: "android" | "ios" | "web" | null;
  chapterIds: string[];
  leaderChapterIds: string[];
  meetingsAttended: number;
}

export interface Chapter {
  id: string;
  name: string;
  city: string;
  stateProvince: string | null;
  country: string;
  language: string;
  timezone: string;
  logoUrl: string | null;
  groupPhotoUrl: string | null;
  lat: number;
  lng: number;
  mode: ChapterMode;
  createdAt: string;
  memberCount: number;
  status: ChapterStatus;
  defaultMeetingAddress: string | null;
  /** The saved venue's name for defaultMeetingAddress (GET only). */
  defaultMeetingLocationName?: string | null;
  meetingInstructions: string | null;
  description: string | null;
  donationUrl: string | null;
}

export interface ChapterSummary {
  id: string;
  name: string;
  city: string;
  country: string;
  lat: number;
  lng: number;
  createdAt: string;
  status: ChapterStatus;
  distanceKm?: number;
  memberCount?: number;
}

export interface Membership {
  chapterId: string;
  userId: string;
  userName?: string;
  profilePictureUrl?: string;
  role: "member" | "leader";
  mutedByLeader: boolean;
  selfMuted: boolean;
  joinedAt: string;
  meetingsAttended?: number;
}

export interface ChatMessage {
  chapterId: string;
  id: string;
  senderId: string;
  senderName: string;
  /** null for a message sent before this field existed, or by a sender
   *  who's never set/had a photo. */
  senderProfilePictureUrl: string | null;
  senderRole: "member" | "leader" | "admin";
  text: string;
  sentAt: string;
  /** Deleted by a Facilitator/Admin - the API sends it with no text and
   *  no author (senderId/senderName empty). */
  deleted?: boolean;
  /** Its author deleted it - drop it rather than show a placeholder. */
  removed?: boolean;
  /** Set once its sender edited it ("edited" next to the time). */
  editedAt?: string;
}

export interface MessagePage {
  messages: ChatMessage[];
  nextCursor: string | undefined;
  /** On a poll: messages edited or deleted in the last few minutes, as they
   *  are now, to swap into what's already on screen. */
  changed?: ChatMessage[];
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  action: string;
  target: string;
  at: string;
  /** Resolved server-side (api/src/admin/audit-describe.ts) - undefined
   *  fields for an account that no longer exists. */
  actor: { name?: string; email?: string };
  /** `target` split on ":" with each id resolved - a chapter's name, or a
   *  user's "Name <email>"; dates/slugs/etc. stay plain text. */
  targetParts: Array<{ kind: "chapter" | "user" | "text"; value: string; label?: string }>;
}

export interface AuditPage {
  entries: AuditLogEntry[];
  nextCursor: string | undefined;
}

export interface RecurrenceRule {
  chapterId: string;
  dayOfWeek: number;
  time: string;
  address: string;
  intervalWeeks?: number;
  startDate?: string;
  /** A second weekday the meeting alternates onto every other week -
   *  "alternating Tuesdays and Wednesdays". Mutually exclusive with
   *  intervalWeeks > 1 in practice. */
  alternateDayOfWeek?: number | null;
  instructions?: string | null;
  /** Spots/waitlist/check-in for every occurrence (unless one has its
   *  own). Unset/null = all off. */
  rsvpSettings?: RsvpSettings | null;
}

export type MeetingSource = "manual" | "recurring";

export type MeetingStatus = "scheduled" | "canceled";

// GET /admin/meetings returns raw Meeting records - no `rsvped` (that's
// only meaningful from a single calling member's point of view). For an
// upcoming range it also includes not-yet-materialized recurring
// occurrences (no item yet, so no createdAt, and 0 RSVPs).
export interface HistoricalMeeting {
  chapterId: string;
  date: string;
  time: string;
  address: string;
  source: MeetingSource;
  attendanceCount: number | null;
  photoUrl: string | null;
  topic: string | null;
  instructions: string | null;
  status: MeetingStatus;
  createdAt?: string;
  /** Only set by GET /admin/meetings (AdminMeetingsView.tsx) - undefined
   *  for a PastMeeting (GET /chapters/{chapterId}/meetings/past), which
   *  doesn't compute it. */
  rsvpCount?: number;
  /** The global weekly topic's text, but only when this meeting has no
   *  topic of its own *and* falls in the current ISO week - the one week
   *  that can have a published topic to show. Also only set by GET
   *  /admin/meetings; null (not just absent) when it doesn't apply. */
  weeklyTopic?: string | null;
  /** Whether this meeting's real start (date+time, in its chapter's own
   *  timezone) has already passed - AdminMeetingsView.tsx filters on this,
   *  not just date, since "Upcoming" and "Past" both default to a range
   *  that includes today at its boundary. Only set by GET /admin/meetings. */
  hasStarted?: boolean;
}

// GET /me/pending-reports - a recent past meeting in a chapter the caller
// Leads that's still missing its attendance count and/or group photo
// (Home.tsx's "Pending meeting reports").
export interface PendingReport {
  chapterId: string;
  chapterName: string;
  country: string;
  date: string;
  time: string;
  rsvpCount: number;
  /** The report so far - Home.tsx's popup opens pre-filled with it. */
  attendanceCount: number | null;
  photoUrl: string | null;
  attendanceReported: boolean;
  photoUploaded: boolean;
}

// GET /me/pending-reviews - a recent past meeting the caller RSVP'd to and
// hasn't reviewed or dismissed yet (Home.tsx's "Pending reviews").
export interface PendingReview {
  chapterId: string;
  chapterName: string;
  country: string;
  date: string;
  time: string;
  photoUrl: string | null;
  donationUrl?: string | null;
}

export interface MeetingBase {
  chapterId: string;
  date: string;
  time: string;
  address: string;
  instructions: string | null;
  source: MeetingSource;
  status: MeetingStatus;
  /** Set when a Facilitator moved this meeting to another date - this
   *  date is then canceled and its page links on (EditMeeting.tsx). */
  movedTo?: string;
  /** This meeting's own picture (EditMeeting.tsx) - shown instead of the
   *  group photo on its page. Unset for most meetings. */
  imageUrl?: string | null;
  rsvped: boolean;
  /** The caller facilitates this meeting's group, so they always count as
   *  attending (api/src/meetings/repo.ts) - shown instead of Attend/
   *  Withdraw, which wouldn't change anything for them. */
  facilitating?: boolean;
  /** The caller answered "Not going" (RSVP No) - cleared by RSVPing. */
  declined?: boolean;
  rsvpCount: number;
  /** The group's saved venue name for this meeting's address
   *  (LocationPicker.tsx), null when the address isn't a saved venue. */
  locationName?: string | null;
  /** Effective spots/waitlist/check-in settings (api meetings/rsvp-
   *  settings.ts) - all off unless a Facilitator turned them on. */
  rsvpSettings: RsvpSettings;
  /** null when there's no capacity. */
  spotsLeft: number | null;
  waitlistCount: number;
  /** The caller's place on the waitlist (1 = next), null if not on it. */
  waitlistPosition: number | null;
  rsvpsClosed: boolean;
  /** The topic live for this meeting's own week (null past the current
   *  week, since topics aren't scheduled ahead of time yet) - distinct
   *  from a materialized meeting's own manual `topic` override below. */
  effectiveTopic: EffectiveTopic | null;
}

export type Meeting =
  | (MeetingBase & {
      materialized: true;
      checkInFinishedAt?: string;
      attendanceCount: number | null;
      photoUrl: string | null;
      topic: string | null;
      createdAt: string;
    })
  | (MeetingBase & { materialized: false });

export interface Rsvp {
  chapterId: string;
  date: string;
  userId: string;
  rsvpAt: string;
}

// GET .../meetings/:date/rsvps (Leader/Admin only) - Rsvp enriched with the
// member's display name, resolved server-side from their Membership.
// `facilitator`: counted because they facilitate the group, whether or
// not they RSVP'd themselves (api/src/meetings/repo.ts's listRsvps).
export type RsvpEntry = Rsvp & { userName: string; facilitator?: boolean };

export interface MeetingReview {
  chapterId: string;
  date: string;
  userId: string;
  userName: string;
  rating: 1 | 2 | 3 | 4 | 5;
  comment: string;
  createdAt: string;
  updatedAt: string;
}

export type PastMeeting = HistoricalMeeting & {
  reviews: MeetingReview[];
  /** The row's topic picture - its own topic's catalog image, else that
   *  week's weekly topic image. */
  topicImageUrl?: string | null;
  /** Whether the caller RSVP'd - only a member who did can rate/review
   *  this meeting (POST .../review enforces this server-side too). */
  rsvped: boolean;
};

// GET /chapters/{chapterId}/meetings/{date} - a single meeting's own page
// (MeetingDetail.tsx), a superset of Meeting with reviews included so the
// page can show ratings/comments once the meeting is in the past.
// effectiveTopic is only set (non-null) when this meeting has no topic of
// its own - the chapter's live weekly topic for that meeting's week, as a
// fallback so "TBD" doesn't show up right after a topic's been published.
export type MeetingWithReviews = Meeting & {
  reviews: MeetingReview[];
  effectiveTopic: EffectiveTopic | null;
  /** The catalog entry matching this meeting's own `topic` by name, if
   *  any (jumpOffQuestions null for a signed-out viewer). */
  topicDetail: {
    imageUrl: string | null;
    jumpOffQuestions: string | null;
  } | null;
};

export interface EffectiveTopic {
  weekId: string;
  imageUrl: string;
  text: string;
  jumpOffQuestions: string | null;
  source: "override" | "global";
}

// Home.tsx's "Find more meetings" -> NearbyMeetings.tsx (route
// /meetings/nearby) - api/src/meetings/nearby.ts's response shape.
export interface NearbyMeeting {
  chapterId: string;
  chapterName: string;
  logoUrl: string | null;
  city: string;
  country: string;
  distanceKm: number;
  date: string;
  time: string;
  address: string;
  rsvpCount: number;
  topicText: string | null;
  topicImageUrl: string | null;
}

export interface WeeklyStats {
  weekId: string;
  meetings: number;
  attendance: number;
}

export interface AnalyticsSummary {
  fromDate: string;
  toDate: string;
  totalMeetings: number;
  chaptersActive: number;
  meetingsWithAttendanceReported: number;
  totalAttendance: number;
  averageAttendance: number | null;
  byWeek: WeeklyStats[];
}

export interface CollationPhoto {
  chapterId: string;
  date: string;
  photoUrl: string;
}

export interface Collation {
  weekId: string;
  photos: CollationPhoto[];
  generatedAt: string;
}

export interface TopicCatalogEntry {
  slug: string;
  name: string;
  imageUrl: string | null;
  jumpOffQuestions: string | null;
  jumpOffQuestionsEs: string | null;
  jumpOffQuestionsFr: string | null;
  createdAt: string;
  /** The most recent date (ISO timestamp) this entry's name matched a
   *  published global weekly topic, or null if it never has. Only set by
   *  GET /topic-catalog (AdminTopicCatalog.tsx) - undefined from
   *  POST/PUT /topic-catalog's create/update response, which doesn't
   *  compute it. */
  lastFeaturedAt?: string | null;
}

export type TopicSuggestionStatus = "pending" | "approved" | "rejected";

export interface TopicSuggestion {
  id: string;
  name: string;
  jumpOffQuestions: string | null;
  suggestedBy: string;
  suggestedByName: string;
  status: TopicSuggestionStatus;
  approvedSlug: string | null;
  createdAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
}

export interface BannedMember {
  chapterId: string;
  userId: string;
  userName: string;
  reason: string | null;
  bannedBy: string;
  bannedAt: string;
}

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

export type NotificationType =
  | "role_elevated"
  | "meeting_reminder"
  | "meeting_today"
  | "meeting_canceled"
  | "meeting_changed"
  | "waitlist_promoted"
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

// A meeting's (or series') attendance controls - mirrors api/src/types.ts.
export interface RsvpSettings {
  capacity: number | null;
  waitlist: boolean;
  autoPromote: boolean;
  closeHoursBefore: number | null;
  lateCancelHours: number;
  checkIn: boolean;
}

export const DEFAULT_RSVP_SETTINGS: RsvpSettings = {
  capacity: null,
  waitlist: false,
  autoPromote: false,
  closeHoursBefore: null,
  lateCancelHours: 24,
  checkIn: false,
};

// One member at one meeting (api meetings/rsvp-history.ts's Outcome).
export type Outcome =
  | "came"
  | "no_show"
  | "excused"
  | "late_cancel"
  | "cancelled"
  | "rsvped"
  | "going"
  | "waitlist"
  | "none";

export interface HistorySummary {
  total: number;
  kept: number;
  came: number;
  lateCancels: number;
  noShows: number;
  excused: number;
  cancelled: number;
}

export interface CancelPattern {
  weekday: number;
  partOfDay: "morning" | "afternoon" | "evening" | "night";
  avgHoursBefore: number;
}

export interface MemberHistory {
  outcomes: Outcome[];
  summary: HistorySummary;
  pattern: CancelPattern | null;
}

export type RsvpAction =
  | "going"
  | "cancelled"
  | "waitlisted"
  | "left_waitlist"
  | "promoted"
  | "removed"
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
  hoursBefore: number | null;
  late?: boolean;
  by?: string;
}

// GET .../meetings/:date/rsvp-queue (RsvpQueue.tsx)
export interface RsvpQueue {
  settings: RsvpSettings;
  /** The meeting has started - the lists can't be changed any more. */
  started: boolean;
  historyDates: string[];
  going: Array<{ userId: string; userName: string; rsvpAt: string; history: MemberHistory }>;
  waitlist: Array<{
    userId: string;
    userName: string;
    joinedAt: string;
    position: number;
    history: MemberHistory;
  }>;
  cancelled: Array<{
    userId: string;
    userName: string;
    firstRsvpAt: string | null;
    cancelledAt: string;
    hoursBefore: number | null;
    late: boolean;
    history: MemberHistory;
  }>;
}

export type CheckInStatus = "here" | "no_show" | "excused";

export interface CheckInPerson {
  userId: string;
  userName: string;
  status: CheckInStatus | null;
  summary: HistorySummary;
}

// GET .../meetings/:date/check-in (CheckIn.tsx)
export interface CheckInData {
  settings: RsvpSettings;
  finishedAt: string | null;
  going: CheckInPerson[];
  waitlist: CheckInPerson[];
  walkIns: CheckInPerson[];
  others: Array<{ userId: string; userName: string }>;
}

// GET /chapters/:id/rsvp-report (RsvpReport.tsx)
export interface RsvpReport {
  meetings: Array<{ date: string; time: string }>;
  members: Array<MemberHistory & { userId: string; userName: string }>;
}

// GET /chapters/:id/rsvp-export
export interface RsvpExport {
  timeZone: string;
  events: Array<RsvpLogEntry & { userName: string }>;
  rows: Array<{
    userName: string;
    date: string;
    time: string;
    firstRsvpAt: string | null;
    cancelledAt: string | null;
    hoursBefore: number | null;
    outcome: Outcome;
  }>;
}

// GET /chapters/:id/members/:userId/rsvp-history (MemberHistoryModal.tsx)
export interface MemberRsvpHistory {
  userId: string;
  userName: string;
  joinedAt: string | null;
  note: string;
  summary: HistorySummary;
  pattern: CancelPattern | null;
  timeline: Array<{ date: string; time: string; outcome: Outcome; events: RsvpLogEntry[] }>;
}

// A group's saved venue (LocationPicker.tsx).
export interface MeetingLocation {
  id: string;
  chapterId: string;
  name: string;
  address: string;
  createdAt: string;
  updatedAt: string;
}

// Direct messages - api/src/types.ts's InboxThread has the full story: a
// "member" thread is one Member's conversation with their group's
// Facilitators, an "announcement" a Facilitator's message to the group.
export type InboxThreadKind = "member" | "announcement";

export interface InboxThread {
  id: string;
  kind: InboxThreadKind;
  chapterId: string;
  chapterName: string;
  subject: string;
  memberId?: string;
  memberName?: string;
  createdBy: string;
  createdAt: string;
  recipientCount?: number;
  /** Announcements: who it went to (unset on older ones). */
  recipients?: Array<{ userId: string; name: string }>;
}

export interface InboxMessage {
  id: string;
  threadId: string;
  chapterId: string;
  senderId: string;
  senderName: string;
  senderProfilePictureUrl: string | null;
  senderRole: "member" | "leader" | "admin";
  /** Markdown. Empty once deleted. */
  body: string;
  sentAt: string;
  /** The subject it was sent with, if any. */
  subject?: string;
  /** A copy of this announcement, delivered into this conversation. */
  announcementId?: string;
  editedAt?: string;
  deleted?: boolean;
}

export interface InboxEntry {
  threadId: string;
  kind: InboxThreadKind;
  chapterId: string;
  chapterName: string;
  subject: string;
  withName: string;
  lastSnippet: string;
  lastSenderName: string;
  lastAt: string;
  lastDeleted?: boolean;
  unread: boolean;
  sent?: boolean;
  recipientCount?: number;
}

export type AnnouncementAudience =
  | { type: "all" }
  | { type: "leadership" }
  | { type: "custom"; userIds: string[] }
  | { type: "active"; days: number }
  | { type: "inactive"; days: number }
  | { type: "rsvp"; date: string; statuses: Array<"yes" | "no" | "waitlist" | "none"> };
