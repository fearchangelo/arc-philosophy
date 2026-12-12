import { config } from "./config";
import {
  getFreshIdToken,
  getIdToken,
  handleSessionExpired,
  hasRefreshToken,
  refreshTokens,
} from "./auth";
import type {
  AnnouncementAudience,
  InboxEntry,
  InboxMessage,
  InboxThread,
  AdminMemberDetail,
  AdminUserSummary,
  AnalyticsSummary,
  AuditPage,
  BannedMember,
  Chapter,
  ChapterMode,
  ChapterStatus,
  ChapterSummary,
  ChatMessage,
  Collation,
  EffectiveTopic,
  Facilitator,
  FeatureFlagKey,
  FeatureFlags,
  HistoricalMeeting,
  Meeting,
  MeetingReview,
  MeetingWithReviews,
  Membership,
  MessagePage,
  NearbyMeeting,
  Notification,
  PastMeeting,
  PendingReport,
  PendingReview,
  CheckInData,
  MeetingLocation,
  MemberRsvpHistory,
  RsvpExport,
  RsvpQueue,
  RsvpReport,
  RsvpSettings,
  RecurrenceRule,
  Report,
  RsvpEntry,
  TopicCatalogEntry,
  TopicSuggestion,
  UserProfile,
} from "./types";
import { trackRequest } from "./inflight";
import { setSuspended } from "./suspension";

// Carries the HTTP status so callers can distinguish an *expected* status
// (e.g. 404 "not a member yet" - see ChapterChat.tsx's join prompt) from a
// genuine failure, rather than pattern-matching the error message.
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

function request<T>(path: string, init?: RequestInit): Promise<T> {
  return trackRequest(sendRequest<T>(path, init));
}

async function sendRequest<T>(path: string, init?: RequestInit, retried = false): Promise<T> {
  // Renewed first if it's expired or about to be (auth.ts's 30-day
  // refresh token) - so an hour-old tab just keeps working.
  const token = await getFreshIdToken();
  const response = await fetch(`${config.apiUrl}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      // API Gateway's JWT authorizer (infra/lib/constructs/api.ts) parses
      // this per RFC 6750 and requires the "Bearer " scheme prefix - a
      // bare token is rejected with 401 before the Lambda ever runs.
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...init?.headers,
    },
  });
  if (response.status === 401) {
    // A token the expiry check thought was fine can still be refused
    // (clock skew, revoked) - one refresh-and-retry before giving up.
    if (!retried && getIdToken() && hasRefreshToken()) {
      const renewed = await refreshTokens().catch(() => false);
      if (renewed) return sendRequest<T>(path, init, true);
    }
    // Checked fresh here, not the `token` captured above: a real
    // session end still has a (stale) token present right up until
    // this response arrives, so this fires correctly for that case. But a
    // request already in flight *when the user clicks Sign Out* also 401s
    // (logoutUrl() clears the token before its own navigation lands) - by
    // the time that response comes back getIdToken() is already null, so
    // this skips redirecting a second time and lets the real sign-out
    // navigation (already underway) finish undisturbed instead of
    // clobbering it with /login/email?expired=1.
    if (getIdToken()) {
      // Redirect now and never resolve, rather than throw: every call
      // site's own .catch would otherwise render its own generic error
      // for the instant before the redirect lands - the "weird 401
      // errors" this replaces with one clear message on /login/email.
      handleSessionExpired();
    }
    return new Promise<T>(() => {});
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({ error: response.statusText }));
    // This account is suspended (api handler.ts's SUSPENDED_ALLOWED) -
    // App.tsx shows the suspended screen instead of whatever asked.
    if (response.status === 403 && (body as { code?: string }).code === "suspended") {
      setSuspended(true);
    }
    throw new ApiError(
      (body as { error?: string }).error ?? `Request failed: ${response.status}`,
      response.status,
    );
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

// Fired after the signed-in user's own profile is saved, with the saved
// UserProfile as `detail` - see updateMyProfile below and TopNav.tsx.
export const PROFILE_UPDATED_EVENT = "philosophy:profile-updated";

// Fired after the user's notifications are marked read or deleted, so
// TopNav's unread badge drops right away - see Notifications.tsx.
export const NOTIFICATIONS_CHANGED_EVENT = "philosophy:notifications-changed";
// Same idea for the Inbox's unread badge (Inbox.tsx/InboxThread.tsx).
export const INBOX_CHANGED_EVENT = "philosophy:inbox-changed";

export const api = {
  listChapters: (near?: { lat: number; lng: number }) => {
    const q = near ? `?lat=${near.lat}&lng=${near.lng}` : "";
    return request<ChapterSummary[]>(`/chapters${q}`);
  },
  getChapter: (chapterId: string) => request<Chapter>(`/chapters/${chapterId}`),
  createChapter: (
    input: Omit<
      Chapter,
      | "id"
      | "mode"
      | "createdAt"
      | "memberCount"
      | "status"
      | "defaultMeetingAddress"
      | "meetingInstructions"
      | "description"
      | "stateProvince"
      | "donationUrl"
    >,
  ) => request<Chapter>("/chapters", { method: "POST", body: JSON.stringify(input) }),
  updateChapter: (chapterId: string, edits: Partial<Omit<Chapter, "id" | "mode" | "createdAt">>) =>
    request<Chapter>(`/chapters/${chapterId}`, { method: "PUT", body: JSON.stringify(edits) }),
  getNewChapterPhotoUploadUrl: (contentType: string) =>
    request<{ uploadUrl: string; photoUrl: string }>(
      `/chapters/photo-upload-url?contentType=${encodeURIComponent(contentType)}`,
    ),
  getChapterPhotoUploadUrl: (chapterId: string, contentType: string) =>
    request<{ uploadUrl: string; photoUrl: string }>(
      `/chapters/${chapterId}/photo-upload-url?contentType=${encodeURIComponent(contentType)}`,
    ),
  setChapterMode: (chapterId: string, mode: ChapterMode) =>
    request(`/chapters/${chapterId}/mode`, { method: "PUT", body: JSON.stringify({ mode }) }),
  setChapterStatus: (chapterId: string, status: ChapterStatus) =>
    request(`/chapters/${chapterId}/status`, { method: "PUT", body: JSON.stringify({ status }) }),
  getMyMembership: (chapterId: string) => request<Membership>(`/chapters/${chapterId}/membership`),
  joinChapter: (chapterId: string) =>
    request<Membership>(`/chapters/${chapterId}/membership`, { method: "POST" }),
  leaveChapter: (chapterId: string) =>
    request(`/chapters/${chapterId}/membership`, { method: "DELETE" }),
  getMyLeaderships: () => request<string[]>("/me/leaderships"),
  getMyMemberships: () => request<string[]>("/me/memberships"),
  // Mobile app push notifications (web/src/lib/native.ts).
  registerDevice: (platform: "ios" | "android", token: string) =>
    request<void>("/me/devices", { method: "POST", body: JSON.stringify({ platform, token }) }),
  unregisterDevice: (token: string) =>
    request<void>("/me/devices", { method: "DELETE", body: JSON.stringify({ token }) }),
  getPendingReports: () => request<PendingReport[]>("/me/pending-reports"),
  getPendingReviews: () => request<PendingReview[]>("/me/pending-reviews"),
  /** GDPR subject access - everything the app holds about the caller. */
  exportMyData: () => request<Record<string, unknown>>("/me/data-export"),
  /** GDPR erasure - deletes the caller's account and personal data. */
  deleteMyAccount: () => request<unknown>("/me/account", { method: "DELETE" }),
  exportMemberData: (sub: string) =>
    request<Record<string, unknown>>(`/admin/users/${sub}/data-export`),
  deleteMemberAccount: (sub: string) =>
    request<unknown>(`/admin/users/${sub}`, { method: "DELETE" }),
  listMembers: (chapterId: string) => request<Membership[]>(`/chapters/${chapterId}/members`),
  listFacilitators: (chapterId: string) =>
    request<Facilitator[]>(`/chapters/${chapterId}/facilitators`),
  getMyProfile: () =>
    request<UserProfile>("/me/profile").then((profile) => {
      // The one place a lifted suspension is noticed (lib/suspension.ts).
      setSuspended(Boolean(profile.suspended));
      return profile;
    }),
  markOnboardingComplete: () => request<void>("/me/onboarding-complete", { method: "POST" }),
  listInbox: () => request<{ entries: InboxEntry[]; unreadCount: number }>("/me/inbox"),
  getInboxThread: (threadId: string) =>
    request<{ thread: InboxThread; messages: InboxMessage[]; canReply: boolean }>(
      `/me/inbox/${encodeURIComponent(threadId)}`,
    ),
  replyInInbox: (threadId: string, body: string) =>
    request<{ threadId: string }>(`/me/inbox/${encodeURIComponent(threadId)}/messages`, {
      method: "POST",
      body: JSON.stringify({ body }),
    }),
  editInboxMessage: (threadId: string, messageId: string, body: string) =>
    request<void>(
      `/me/inbox/${encodeURIComponent(threadId)}/messages/${encodeURIComponent(messageId)}`,
      { method: "PUT", body: JSON.stringify({ body }) },
    ),
  deleteInboxMessage: (threadId: string, messageId: string) =>
    request<void>(
      `/me/inbox/${encodeURIComponent(threadId)}/messages/${encodeURIComponent(messageId)}`,
      { method: "DELETE" },
    ),
  messageFacilitators: (chapterId: string, fields: { subject: string; body: string }) =>
    request<{ threadId: string }>(`/chapters/${chapterId}/facilitator-messages`, {
      method: "POST",
      body: JSON.stringify(fields),
    }),
  previewAnnouncement: (chapterId: string, audience: AnnouncementAudience) =>
    request<{ count: number }>(`/chapters/${chapterId}/announcements`, {
      method: "POST",
      body: JSON.stringify({ audience, preview: true }),
    }),
  sendAnnouncement: (
    chapterId: string,
    fields: { subject: string; body: string; audience: AnnouncementAudience },
  ) =>
    request<{ threadId: string; count: number }>(`/chapters/${chapterId}/announcements`, {
      method: "POST",
      body: JSON.stringify(fields),
    }),
  markIntroSeen: () => request<void>("/me/intro-seen", { method: "POST" }),
  getLastWeekReach: () => request<{ attendance: number; countries: number }>("/stats/last-week"),
  updateMyProfile: (edits: {
    firstName?: string;
    lastName?: string;
    email?: string;
    profilePictureUrl?: string;
    language?: string;
  }) =>
    request<UserProfile>("/me/profile", { method: "PUT", body: JSON.stringify(edits) }).then(
      (profile) => {
        // TopNav loads the profile once - this lets it pick up a new name/
        // photo right away (e.g. a new account's first save, which would
        // otherwise keep the email-derived "O" avatar until a reload).
        window.dispatchEvent(new CustomEvent(PROFILE_UPDATED_EVENT, { detail: profile }));
        return profile;
      },
    ),
  getMyProfilePhotoUploadUrl: (contentType: string) =>
    request<{ uploadUrl: string; photoUrl: string }>(
      `/me/profile/photo-upload-url?contentType=${encodeURIComponent(contentType)}`,
    ),
  findUserByEmail: (email: string) =>
    request<{ sub: string; email: string }>(`/admin/users?email=${encodeURIComponent(email)}`),
  listAllUsers: () => request<AdminUserSummary[]>("/admin/users"),
  getAdminMemberDetail: (sub: string) =>
    request<AdminMemberDetail>(`/admin/users/${encodeURIComponent(sub)}`),
  grantAdmin: (sub: string) =>
    request(`/admin/users/${encodeURIComponent(sub)}/admin`, { method: "PUT" }),
  revokeAdmin: (sub: string) =>
    request(`/admin/users/${encodeURIComponent(sub)}/admin`, { method: "DELETE" }),
  setTestNewUser: (sub: string, value: boolean) =>
    request(`/admin/users/${encodeURIComponent(sub)}/test-new-user`, {
      method: "PUT",
      body: JSON.stringify({ value }),
    }),
  geocode: (city: string, country: string) =>
    request<{ lat: number; lng: number }>(
      `/geocode?city=${encodeURIComponent(city)}&country=${encodeURIComponent(country)}`,
    ),
  appointLeader: (chapterId: string, userId: string) =>
    request<Membership>(`/chapters/${chapterId}/leaders/${userId}`, { method: "PUT" }),
  removeLeader: (chapterId: string, userId: string) =>
    request<Membership>(`/chapters/${chapterId}/leaders/${userId}`, { method: "DELETE" }),
  muteMember: (chapterId: string, userId: string, muted: boolean) =>
    request(`/chapters/${chapterId}/members/${userId}/mute`, {
      method: "PUT",
      body: JSON.stringify({ muted }),
    }),
  listMessages: (chapterId: string, since?: string) => {
    const q = since ? `?since=${since}` : "";
    return request<MessagePage>(`/chapters/${chapterId}/messages${q}`);
  },
  editMessage: (chapterId: string, messageId: string, text: string) =>
    request<ChatMessage>(`/chapters/${chapterId}/messages/${messageId}`, {
      method: "PUT",
      body: JSON.stringify({ text }),
    }),
  deleteMessage: (chapterId: string, messageId: string) =>
    request<void>(`/chapters/${chapterId}/messages/${messageId}`, { method: "DELETE" }),
  postMessage: (chapterId: string, text: string) =>
    request<ChatMessage>(`/chapters/${chapterId}/messages`, {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  setSelfMute: (chapterId: string, selfMuted: boolean) =>
    request(`/chapters/${chapterId}/self-mute`, {
      method: "PUT",
      body: JSON.stringify({ selfMuted }),
    }),
  // log "activity" - the Member activity log instead of Admin/Leader actions.
  listAuditLog: (before?: string, log: "audit" | "activity" = "audit") => {
    const params = new URLSearchParams();
    if (before) params.set("before", before);
    if (log === "activity") params.set("log", "activity");
    const q = params.toString() ? `?${params}` : "";
    return request<AuditPage>(`/admin/audit-log${q}`);
  },

  getAnalytics: (weeks?: number) => {
    const q = weeks ? `?weeks=${weeks}` : "";
    return request<AnalyticsSummary>(`/admin/analytics${q}`);
  },
  listAdminMeetings: (from?: string, to?: string) => {
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    const q = params.toString();
    return request<HistoricalMeeting[]>(`/admin/meetings${q ? `?${q}` : ""}`);
  },
  cancelMeetings: (items: Array<{ chapterId: string; date: string }>) =>
    request<{
      canceled: number;
      failed: Array<{ chapterId: string; date: string; reason: string }>;
    }>("/admin/meetings/cancel", {
      method: "POST",
      body: JSON.stringify({ items }),
    }),
  deleteMeetings: (items: Array<{ chapterId: string; date: string }>) =>
    request<{ deleted: number }>("/admin/meetings/delete", {
      method: "POST",
      body: JSON.stringify({ items }),
    }),
  getCollation: (weekId: string) => request<Collation>(`/admin/collations/${weekId}`),
  generateCollation: () => request<Collation>("/admin/collations/generate", { method: "POST" }),

  listTopicCatalog: () => request<TopicCatalogEntry[]>("/topic-catalog"),
  createTopicCatalogEntry: (
    name: string,
    imageUrl?: string | null,
    jumpOffQuestions?: string | null,
    jumpOffQuestionsEs?: string | null,
    jumpOffQuestionsFr?: string | null,
  ) =>
    request<TopicCatalogEntry>("/topic-catalog", {
      method: "POST",
      body: JSON.stringify({
        name,
        imageUrl,
        jumpOffQuestions,
        jumpOffQuestionsEs,
        jumpOffQuestionsFr,
      }),
    }),
  updateTopicCatalogEntry: (
    slug: string,
    edits: {
      name?: string;
      imageUrl?: string | null;
      jumpOffQuestions?: string | null;
      jumpOffQuestionsEs?: string | null;
      jumpOffQuestionsFr?: string | null;
    },
  ) =>
    request<TopicCatalogEntry>(`/topic-catalog/${encodeURIComponent(slug)}`, {
      method: "PUT",
      body: JSON.stringify(edits),
    }),
  getTopicCatalogPhotoUploadUrl: (contentType: string) =>
    request<{ uploadUrl: string; photoUrl: string }>(
      `/topic-catalog/photo-upload-url?contentType=${encodeURIComponent(contentType)}`,
    ),

  listMeetings: (chapterId: string) => request<Meeting[]>(`/chapters/${chapterId}/meetings`),
  listNearbyMeetings: (chapterId: string, origin?: { lat: number; lng: number }) =>
    request<NearbyMeeting[]>(
      `/chapters/${chapterId}/nearby-meetings${origin ? `?lat=${origin.lat}&lng=${origin.lng}` : ""}`,
    ),
  listPastMeetings: (chapterId: string, limit?: number) =>
    request<PastMeeting[]>(`/chapters/${chapterId}/meetings/past${limit ? `?limit=${limit}` : ""}`),
  getMeeting: (chapterId: string, date: string) =>
    request<MeetingWithReviews>(`/chapters/${chapterId}/meetings/${date}`),
  cancelMeeting: (chapterId: string, date: string) =>
    request(`/chapters/${chapterId}/meetings/${date}`, { method: "DELETE" }),
  updateMeeting: (
    chapterId: string,
    date: string,
    edits: {
      /** A different date moves the meeting there (RSVPs come along). */
      date?: string;
      time?: string;
      address?: string;
      topic?: string | null;
      instructions?: string | null;
      /** null goes back to the group photo. */
      imageUrl?: string | null;
      /** null goes back to the series' settings. */
      rsvpSettings?: RsvpSettings | null;
    },
  ) =>
    request<Meeting>(`/chapters/${chapterId}/meetings/${date}`, {
      method: "PUT",
      body: JSON.stringify(edits),
    }),
  submitReview: (chapterId: string, date: string, rating: number, comment: string) =>
    request<MeetingReview>(`/chapters/${chapterId}/meetings/${date}/review`, {
      method: "POST",
      body: JSON.stringify({ rating, comment }),
    }),
  dismissReview: (chapterId: string, date: string) =>
    request<void>(`/chapters/${chapterId}/meetings/${date}/review/dismiss`, { method: "POST" }),
  createMeeting: (
    chapterId: string,
    date: string,
    time: string,
    address: string,
    topic?: string,
    instructions?: string | null,
    rsvpSettings?: RsvpSettings | null,
  ) =>
    request<Meeting>(`/chapters/${chapterId}/meetings`, {
      method: "POST",
      body: JSON.stringify({ date, time, address, topic, instructions, rsvpSettings }),
    }),
  getRecurrence: (chapterId: string) =>
    request<RecurrenceRule | null>(`/chapters/${chapterId}/recurrence`),
  setRecurrence: (chapterId: string, rule: Omit<RecurrenceRule, "chapterId">) =>
    request(`/chapters/${chapterId}/recurrence`, { method: "PUT", body: JSON.stringify(rule) }),
  removeRecurrence: (chapterId: string) =>
    request(`/chapters/${chapterId}/recurrence`, { method: "DELETE" }),
  /** undefined = going; {status: "waitlisted"} when the meeting was full. */
  rsvp: (chapterId: string, date: string) =>
    request<{ status: "waitlisted" } | undefined>(`/chapters/${chapterId}/meetings/${date}/rsvp`, {
      method: "POST",
    }),
  getRsvpQueue: (chapterId: string, date: string) =>
    request<RsvpQueue>(`/chapters/${chapterId}/meetings/${date}/rsvp-queue`),
  promoteFromWaitlist: (chapterId: string, date: string, userId: string) =>
    request<void>(`/chapters/${chapterId}/meetings/${date}/waitlist/${userId}/promote`, {
      method: "POST",
    }),
  /** A Facilitator takes someone off the meeting (RSVP or waitlist);
   *  `upcoming` also takes them off the group's other upcoming meetings. */
  removeRsvp: (chapterId: string, date: string, userId: string, upcoming = false) =>
    request<{ removedDates: string[] }>(
      `/chapters/${chapterId}/meetings/${date}/rsvps/${userId}${upcoming ? "?upcoming=1" : ""}`,
      { method: "DELETE" },
    ),
  moveRsvpToWaitlist: (chapterId: string, date: string, userId: string) =>
    request<void>(`/chapters/${chapterId}/meetings/${date}/rsvps/${userId}/waitlist`, {
      method: "POST",
    }),
  getCheckIn: (chapterId: string, date: string) =>
    request<CheckInData>(`/chapters/${chapterId}/meetings/${date}/check-in`),
  setCheckedIn: (chapterId: string, date: string, userId: string, here: boolean) =>
    request<void>(`/chapters/${chapterId}/meetings/${date}/check-in/${userId}`, {
      method: "PUT",
      body: JSON.stringify({ here }),
    }),
  finishCheckIn: (
    chapterId: string,
    date: string,
    outcomes: Record<string, "no_show" | "excused" | "here">,
  ) =>
    request<{ attendanceCount: number; noShows: number }>(
      `/chapters/${chapterId}/meetings/${date}/check-in/finish`,
      { method: "POST", body: JSON.stringify({ outcomes }) },
    ),
  getRsvpReport: (chapterId: string, meetings: number) =>
    request<RsvpReport>(`/chapters/${chapterId}/rsvp-report?meetings=${meetings}`),
  getRsvpExport: (chapterId: string, meetings: number) =>
    request<RsvpExport>(`/chapters/${chapterId}/rsvp-export?meetings=${meetings}`),
  getMemberRsvpHistory: (chapterId: string, userId: string) =>
    request<MemberRsvpHistory>(`/chapters/${chapterId}/members/${userId}/rsvp-history`),
  setMemberNote: (chapterId: string, userId: string, note: string) =>
    request<void>(`/chapters/${chapterId}/members/${userId}/note`, {
      method: "PUT",
      body: JSON.stringify({ note }),
    }),
  listLocations: (chapterId: string) =>
    request<MeetingLocation[]>(`/chapters/${chapterId}/locations`),
  createLocation: (chapterId: string, fields: { name: string; address: string }) =>
    request<MeetingLocation>(`/chapters/${chapterId}/locations`, {
      method: "POST",
      body: JSON.stringify(fields),
    }),
  updateLocation: (chapterId: string, id: string, fields: { name: string; address: string }) =>
    request<MeetingLocation>(`/chapters/${chapterId}/locations/${id}`, {
      method: "PUT",
      body: JSON.stringify(fields),
    }),
  deleteLocation: (chapterId: string, id: string) =>
    request<void>(`/chapters/${chapterId}/locations/${id}`, { method: "DELETE" }),
  cancelRsvp: (chapterId: string, date: string) =>
    request(`/chapters/${chapterId}/meetings/${date}/rsvp`, { method: "DELETE" }),
  /** RSVP "No" - withdraws whatever they had and records "Not going". */
  declineRsvp: (chapterId: string, date: string) =>
    request(`/chapters/${chapterId}/meetings/${date}/rsvp?notGoing=1`, { method: "DELETE" }),
  listRsvps: (chapterId: string, date: string) =>
    request<RsvpEntry[]>(`/chapters/${chapterId}/meetings/${date}/rsvps`),
  reportAttendance: (chapterId: string, date: string, attendanceCount: number, photoUrl?: string) =>
    request<Meeting>(`/chapters/${chapterId}/meetings/${date}/attendance`, {
      method: "PUT",
      body: JSON.stringify({ attendanceCount, photoUrl }),
    }),
  getPhotoUploadUrl: (chapterId: string, date: string, contentType: string) =>
    request<{ uploadUrl: string; photoUrl: string }>(
      `/chapters/${chapterId}/meetings/${date}/photo-upload-url?contentType=${encodeURIComponent(contentType)}`,
    ),

  getChapterTopic: (chapterId: string) => request<EffectiveTopic>(`/chapters/${chapterId}/topic`),
  // chapterIds: publish to just these groups (as their topic for this
  // week) instead of every group - see handler.ts's POST /admin/weekly-topic.
  publishWeeklyTopic: (
    imageUrl: string,
    text: string,
    jumpOffQuestions: string | null = null,
    chapterIds?: string[],
  ) =>
    request("/admin/weekly-topic", {
      method: "POST",
      body: JSON.stringify({ imageUrl, text, jumpOffQuestions, chapterIds }),
    }),
  getWeeklyTopicPhotoUploadUrl: (contentType: string) =>
    request<{ uploadUrl: string; photoUrl: string }>(
      `/admin/weekly-topic/photo-upload-url?contentType=${encodeURIComponent(contentType)}`,
    ),

  // Backlog features (docs/BACKLOG.md), each off by default - see
  // useFeatureFlags.ts and AdminFeatureFlags.tsx.
  getFeatureFlags: () => request<FeatureFlags>("/feature-flags"),
  setFeatureFlag: (key: FeatureFlagKey, enabled: boolean) =>
    request<FeatureFlags>("/admin/feature-flags", {
      method: "PUT",
      body: JSON.stringify({ key, enabled }),
    }),

  suggestTopic: (name: string, jumpOffQuestions?: string | null) =>
    request<TopicSuggestion>("/topic-suggestions", {
      method: "POST",
      body: JSON.stringify({ name, jumpOffQuestions }),
    }),
  listTopicSuggestions: () => request<TopicSuggestion[]>("/admin/topic-suggestions"),
  approveTopicSuggestion: (id: string) =>
    request<TopicSuggestion>(`/admin/topic-suggestions/${id}/approve`, { method: "PUT" }),
  rejectTopicSuggestion: (id: string) =>
    request<TopicSuggestion>(`/admin/topic-suggestions/${id}/reject`, { method: "PUT" }),

  banMember: (chapterId: string, userId: string, reason?: string) =>
    request(`/chapters/${chapterId}/members/${userId}/ban`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  unbanMember: (chapterId: string, userId: string) =>
    request(`/chapters/${chapterId}/members/${userId}/ban`, { method: "DELETE" }),
  listBanned: (chapterId: string) => request<BannedMember[]>(`/chapters/${chapterId}/banned`),

  reportMember: (chapterId: string, reportedUserId: string, reason: string) =>
    request<Report>(`/chapters/${chapterId}/reports`, {
      method: "POST",
      body: JSON.stringify({ reportedUserId, reason }),
    }),
  listReports: (chapterId: string) => request<Report[]>(`/chapters/${chapterId}/reports`),
  resolveReport: (chapterId: string, id: string) =>
    request<Report>(`/chapters/${chapterId}/reports/${id}/resolve`, { method: "PUT" }),

  listNotifications: () => request<Notification[]>("/me/notifications"),
  markNotificationRead: (id: string) =>
    request<void>(`/me/notifications/${id}/read`, { method: "PUT" }),
  deleteNotification: (id: string) =>
    request<void>(`/me/notifications/${id}`, { method: "DELETE" }),
};

// Direct-to-S3 upload using the presigned URL above - not routed through
// our own API (see docs/PLAN.md's Stack section), so it bypasses the
// `request()` helper entirely (no auth header, no JSON body).
export async function uploadPhoto(uploadUrl: string, file: File): Promise<void> {
  const response = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "content-type": file.type },
    body: file,
  });
  if (!response.ok) throw new Error(`Upload failed: ${response.status}`);
}

// Shared "ask for a presigned URL, then upload to it" step behind every
// image-upload input in the app (EditChapter.tsx's logo/group photo,
// EditMeeting.tsx's meeting picture) - callers differ only in which
// getUploadUrl endpoint they hit and which field they store the result in.
export async function uploadImage(
  file: File,
  getUploadUrl: (contentType: string) => Promise<{ uploadUrl: string; photoUrl: string }>,
): Promise<string> {
  const { uploadUrl, photoUrl } = await getUploadUrl(file.type);
  await uploadPhoto(uploadUrl, file);
  return photoUrl;
}
