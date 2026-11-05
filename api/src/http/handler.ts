import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  APIGatewayProxyStructuredResultV2,
} from "aws-lambda";
import {
  displayNameOf,
  isAdmin,
  phoneOf,
  pictureOf,
  signInMethodOf,
  userIdOf,
} from "../lib/authz.js";
import { clientPlatformOf, type ClientPlatform } from "../lib/client-platform.js";
import { hasMeetingStarted } from "../lib/timezone.js";
import * as chapters from "../chapters/repo.js";
import * as membership from "../chapters/membership-repo.js";
import * as chat from "../chat/repo.js";
import * as meetings from "../meetings/repo.js";
import * as nearbyMeetings from "../meetings/nearby.js";
import * as reviews from "../meetings/reviews-repo.js";
import * as tracking from "../meetings/rsvp-tracking.js";
import * as attendance from "../meetings/attendance.js";
import { parseRsvpSettings, rsvpsClosed } from "../meetings/rsvp-settings.js";
import {
  firstRsvpAt,
  outcomeFor,
  summarize,
  type MemberHistory,
} from "../meetings/rsvp-history.js";
import * as locations from "../locations/repo.js";
import * as personalData from "../privacy/personal-data.js";
import * as profile from "../profile/repo.js";
import * as audit from "../admin/audit-repo.js";
import { describeAuditEntries } from "../admin/audit-describe.js";
import * as users from "../admin/users-repo.js";
import * as topics from "../topics/repo.js";
import { topicWeekId } from "../topics/week.js";
import * as topicCatalog from "../topic-catalog/repo.js";
import { getAnalyticsSummary, getLastWeekReach } from "../admin/analytics-repo.js";
import { generateCollation, getCollation } from "../collation/repo.js";
import { createUploadUrl } from "../media/presign.js";
import { geocodeCity } from "../geocode/geocode.js";
import * as flags from "../flags/repo.js";
import * as topicSuggestions from "../topic-suggestions/repo.js";
import * as reports from "../reports/repo.js";
import * as notifications from "../notifications/repo.js";
import * as inbox from "../inbox/repo.js";
import * as inboxSend from "../inbox/send.js";
import * as devices from "../push/devices-repo.js";
import { checkRateLimit } from "../auth/rate-limit.js";
import { publishChapterOgSnapshot } from "../chapters/og-snapshot.js";
import { publishMeetingOgSnapshots } from "../meetings/og-snapshot.js";
import { optionalClaims } from "./optional-claims.js";
import { HttpError, json } from "./respond.js";
import { FEATURE_FLAG_KEYS, type FeatureFlagKey, type SenderRole } from "../types.js";
import { OG_LANGUAGES, type OgLanguage } from "../i18n/og.js";

// How far back each chat poll looks for moderator deletions - comfortably
// longer than the 5s poll interval, so a client that missed a poll or two
// (backgrounded tab, flaky network) still catches up.
const RECENT_DELETION_WINDOW_MS = 10 * 60 * 1000;

// Routed by `event.routeKey` (each route below is registered against this
// same Lambda in infra/lib/constructs/api.ts - see that file for the exact
// method+path list). One handler, not one Lambda per route, mirroring
// arc-personal-assistant/core/src/crud/handler.ts's approach.

// A body that isn't JSON (or isn't a JSON object) is the caller's
// mistake - 400, not the generic 500 an uncaught JSON.parse throw became.
function body(event: APIGatewayProxyEventV2WithJWTAuthorizer): Record<string, unknown> {
  if (!event.body) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(event.body);
  } catch {
    throw new HttpError(400, "Request body must be valid JSON");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new HttpError(400, "Request body must be a JSON object");
  }
  return parsed as Record<string, unknown>;
}

// Repo functions throw plain Errors for expected validation failures (not
// found, not a member, etc. - see e.g. chapters/repo.ts's updateChapter or
// membership-repo.ts's setRole/setMutedByLeader). Callers that don't wrap
// these fall through to the generic 500 handler at the bottom of `handler`,
// which is wrong for a client-correctable error - this centralizes the
// "expected repo Error -> 4xx" conversion so every route does it the same
// way instead of ad hoc try/catch with a copy-pasted message.
async function toHttpError<T>(fn: () => Promise<T>, statusCode: number): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(statusCode, err instanceof Error ? err.message : "Request failed");
  }
}

// `q.limit` is the query-string value "0" for `?limit=0`, which is
// truthy as a string - parse-then-validate instead of testing the string
// itself, since DynamoDB's Limit must be a positive integer (Limit: 0
// throws a ValidationException, surfacing as an opaque 500).
function parsePositiveInt(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

function requireAdmin(claims: Record<string, unknown>): void {
  if (!isAdmin(claims)) throw new HttpError(403, "Admin only");
}

// Defense in depth for every backlog feature (docs/BACKLOG.md) built
// behind a flag - AdminFeatureFlags.tsx hides the UI for a disabled
// feature, but a direct API call must be refused too, not just unlisted.
// 404, not 403: a disabled feature's endpoints don't exist right now, as
// far as a caller is concerned - not "exists, but you're not allowed".
async function requireFeature(key: FeatureFlagKey): Promise<void> {
  const enabled = await flags.getFlags();
  if (!enabled[key]) throw new HttpError(404, "Not found");
}

async function requireLeaderOrAdmin(
  claims: Record<string, unknown>,
  chapterId: string,
  userId: string,
): Promise<void> {
  if (isAdmin(claims)) return;
  const m = await membership.getMembership(chapterId, userId);
  if (m?.role !== "leader") throw new HttpError(403, "Facilitator or Admin only");
}

// A Member can only see a chapter's actual content (its chat, topic, past
// meetings/reviews) once they've joined it - browsing the chapter
// directory itself (GET /chapters, a single chapter's own basic info, its
// recurrence rule, and its upcoming meetings/RSVP counts) stays open to
// any signed-in user, since that's how someone decides whether to join in
// the first place.
async function requireMember(
  claims: Record<string, unknown>,
  chapterId: string,
  userId: string,
): Promise<void> {
  if (isAdmin(claims)) return;
  const m = await membership.getMembership(chapterId, userId);
  if (!m) throw new HttpError(403, "Join the chapter first");
}

// Network-wide version of requireLeaderOrAdmin: a Facilitator (a Leader
// of *any* chapter, not one specific one) or an Admin - the Topic
// Catalog isn't scoped to a chapter, so there's no single chapterId to
// check membership against the way requireLeaderOrAdmin does.
async function requireFacilitatorOrAdmin(
  claims: Record<string, unknown>,
  userId: string,
): Promise<void> {
  if (isAdmin(claims)) return;
  const myMemberships = await membership.listMemberships(userId);
  if (!myMemberships.some((m) => m.role === "leader")) {
    throw new HttpError(403, "Facilitator or Admin only");
  }
}

async function senderRoleFor(
  claims: Record<string, unknown>,
  chapterId: string,
  userId: string,
): Promise<{ role: SenderRole; m: Awaited<ReturnType<typeof membership.getMembership>> }> {
  if (isAdmin(claims)) return { role: "admin", m: undefined };
  const m = await membership.getMembership(chapterId, userId);
  if (!m) throw new HttpError(403, "Join the chapter first");
  return { role: m.role, m };
}

// Prefers an explicit profile (Profile.tsx) over the JWT claims' derived
// identity (Google given/family name + picture, or "Member"/no photo for
// phone/OTP accounts - see authz.ts's displayNameOf/pictureOf). One extra
// GetItem per request, unconditionally - cheap on DynamoDB on-demand, and
// simpler than threading a second, route-specific lookup through every
// place userName/profilePictureUrl is already used (chat, membership,
// reviews).
async function resolveIdentity(
  claims: Record<string, unknown>,
  userId: string,
  platform: ClientPlatform,
): Promise<{ userName: string; profilePictureUrl: string | null }> {
  // An anonymous caller (publicRoutes, signed out) has no profile to look
  // up - skip the GetItem rather than reading a USER# key with no id.
  if (!userId) return { userName: displayNameOf(claims), profilePictureUrl: pictureOf(claims) };
  const saved = await profile.getProfile(userId);
  if (!saved?.firstSeenAt) await noteSignUp(claims, userId, platform);
  try {
    await profile.touchLastActive(userId, saved);
  } catch {
    // Best effort - only feeds the "active/inactive members" audiences.
  }
  return {
    userName: saved?.displayName || displayNameOf(claims),
    profilePictureUrl: saved?.profilePictureUrl ?? pictureOf(claims),
  };
}

// An account this new on its first API call is a sign-up - Google, email
// and phone accounts are all created by Cognito moments before the app's
// first request. Older accounts (created before firstSeenAt existed) just
// get stamped, so they don't show up as sign-ups the day this shipped.
const SIGNUP_WINDOW_MS = 24 * 60 * 60 * 1000;

async function noteSignUp(
  claims: Record<string, unknown>,
  userId: string,
  platform: ClientPlatform,
): Promise<void> {
  if (!(await profile.markFirstSeen(userId))) return;
  const createdAt = await users.getUserCreatedAt(userId);
  if (createdAt && Date.now() - createdAt.getTime() < SIGNUP_WINDOW_MS) {
    await profile.setSignUpPlatform(userId, platform);
    await audit.recordActivity(userId, "user.signup", `${signInMethodOf(claims)}:${platform}`);
  }
}

// Fans out a notification to everyone RSVP'd to a meeting except the
// Leader/Admin who just triggered it (they already know) - shared by the
// cancel and edit-details routes below, the two actions that change what
// an already-RSVP'd meeting means for the people who said they're coming.
// A soft cancel (meetings.cancelMeeting), its audit entry, and the
// meeting_canceled notification to everyone who RSVP'd - shared by the
// per-meeting DELETE .../meetings/{date} and the Admin bulk
// POST /admin/meetings/cancel so the two can't drift apart.
async function cancelAndNotify(chapterId: string, date: string, actorId: string): Promise<void> {
  const canceled = await meetings.cancelMeeting(chapterId, date);
  await audit.record(actorId, "meeting.cancel", `${chapterId}:${date}`);
  // Its shared link now previews as canceled (meetings/og-snapshot.ts).
  await publishMeetingOgSnapshots(chapterId, { ...canceled, materialized: true });
  await notifyRsvpdMembers(chapterId, date, actorId, (chapterName) => ({
    type: "meeting_canceled",
    title: `${chapterName}'s meeting on ${date} was canceled`,
  }));
}

async function notifyRsvpdMembers(
  chapterId: string,
  date: string,
  actorId: string,
  build: (chapterName: string) => {
    type: "meeting_canceled" | "meeting_changed";
    title: string;
    body?: string | null;
  },
): Promise<void> {
  const [chapter, rsvps] = await Promise.all([
    chapters.getChapter(chapterId),
    meetings.listRsvps(chapterId, date),
  ]);
  const { type, title, body } = build(chapter?.name ?? "Your group");
  const link = `/chapters/${chapterId}/meetings/${date}`;
  await Promise.all(
    rsvps
      .filter((r) => r.userId !== actorId)
      .map((r) =>
        notifications.createNotification({
          userId: r.userId,
          type,
          title,
          body: body ?? null,
          link,
        }),
      ),
  );
}

// PUT /admin/users/{sub}/test-new-user's actual reset - real deletes, not
// a display-only filter (see UserProfile.testNewUser's comment for why).
// Only ever cancels a chapter's *upcoming* RSVPs before leaving it - past
// ones are history, same as every other "don't rewrite the past" rule
// this app already follows for meeting/attendance records.
async function resetToNewUser(subjectUserId: string): Promise<void> {
  const memberships = await membership.listMemberships(subjectUserId);
  for (const m of memberships) {
    const chapter = await chapters.getChapter(m.chapterId);
    if (chapter) {
      const upcoming = await meetings.listUpcomingMeetings(m.chapterId, chapter.timezone);
      for (const mtg of upcoming) {
        const existingRsvp = await meetings.getRsvp(m.chapterId, mtg.date, subjectUserId);
        if (existingRsvp) await meetings.cancelRsvp(m.chapterId, mtg.date, subjectUserId);
      }
    }
    await membership.leaveChapter(m.chapterId, subjectUserId);
  }
  await profile.clearOnboardingCompleted(subjectUserId);
}

// "Alex Example" -> "Alex E." - mirrors web/src/lib/initials.ts's
// firstNameLastInitial (chat's privacy rule), applied server-side where a
// name goes to people who shouldn't see full last names.
function firstNameLastInitial(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return name.trim();
  return `${parts[0]} ${parts[parts.length - 1].charAt(0).toUpperCase()}.`;
}

// A generous per-IP ceiling for the small set of GET routes that have no
// Cognito authorizer at all (infra/lib/constructs/api.ts's publicRoutes) -
// loading one group page alone fires several of these (chapter,
// recurrence, meetings, topic, feature-flags), so this needs real
// headroom for a genuine visitor browsing a few pages, while still
// catching a scraper/bot sweeping the whole directory. Reuses the same
// sliding-window limiter as phone sign-in (auth/rate-limit.ts), just
// keyed by IP instead of phone number - the only signal available for a
// caller with no account yet.
const PUBLIC_BROWSE_RATE_LIMIT = 300;

// How many past meetings the RSVP queue/check-in history strips cover.
const HISTORY_STRIP_MEETINGS = 8;

// A member with nothing in the window still gets a full (empty) record.
function historyFor(history: attendance.ChapterHistory, memberId: string): MemberHistory {
  const found = history.histories.get(memberId);
  if (found) return found;
  const outcomes = history.meetings.map(() => "none" as const);
  return { outcomes, summary: summarize(outcomes), pattern: null };
}

// How far back GET /me/pending-reviews looks - same two-week window as
// meetings.listPendingReports' Leader-side reminder.
const PENDING_REVIEW_DAYS = 14;

export async function handler(
  event: APIGatewayProxyEventV2WithJWTAuthorizer,
): Promise<APIGatewayProxyStructuredResultV2> {
  const claims = await optionalClaims(event);
  const userId = userIdOf(claims);

  // The only way this Lambda ever sees an empty userId now is a request
  // that reached one of publicRoutes genuinely signed out - optionalClaims
  // already recovers real claims for a signed-in caller hitting one of
  // those routes with a valid Bearer token, even though API Gateway itself
  // never attaches an authorizer to them (every other route still has the
  // authorizer attached, which rejects an unauthenticated caller before it
  // gets here) - so this is a complete gate for genuinely anonymous
  // traffic, not a route-by-route check.
  if (!userId) {
    const sourceIp = event.requestContext.http.sourceIp;
    const allowed = await checkRateLimit(`public-browse:${sourceIp}`, PUBLIC_BROWSE_RATE_LIMIT);
    if (!allowed) {
      return json(429, { error: "Too many requests - please try again shortly" });
    }
  }

  const { userName, profilePictureUrl: myProfilePictureUrl } = await resolveIdentity(
    claims,
    userId,
    clientPlatformOf(event.headers),
  );
  const p = event.pathParameters ?? {};
  const q = event.queryStringParameters ?? {};

  try {
    switch (event.routeKey) {
      case "GET /chapters": {
        const near = q.lat && q.lng ? { lat: Number(q.lat), lng: Number(q.lng) } : undefined;
        return json(200, await chapters.listChapters(near));
      }

      case "GET /chapters/photo-upload-url": {
        // For NewChapter.tsx, where there's no chapter id yet to scope the
        // upload key to - "new" is a fixed placeholder prefix (not this
        // upload's eventual chapter's id, which doesn't exist until the
        // form actually submits).
        requireAdmin(claims);
        const contentType = q.contentType === "image/png" ? "image/png" : "image/jpeg";
        return json(200, await createUploadUrl("chapters/new", contentType));
      }

      case "POST /chapters": {
        requireAdmin(claims);
        const b = body(event);
        const chapter = await chapters.createChapter({
          name: b.name as string,
          city: b.city as string,
          country: b.country as string,
          language: b.language as string,
          timezone: b.timezone as string,
          logoUrl: (b.logoUrl as string | undefined) ?? null,
          groupPhotoUrl: (b.groupPhotoUrl as string | undefined) ?? null,
          lat: Number(b.lat),
          lng: Number(b.lng),
        });
        await audit.record(userId, "chapter.create", chapter.id);
        await publishChapterOgSnapshot(chapter);
        return json(201, chapter);
      }

      case "GET /chapters/{chapterId}": {
        const chapter = await chapters.getChapter(p.chapterId!);
        if (!chapter) throw new HttpError(404, "Chapter not found");
        // The saved venue's name for the default address, shown above it.
        let venues: Awaited<ReturnType<typeof locations.listLocations>> = [];
        if (chapter.defaultMeetingAddress) {
          try {
            venues = (await locations.listLocations(chapter.id)) ?? [];
          } catch {
            // Without it the address just shows on its own.
          }
        }
        return json(200, {
          ...chapter,
          defaultMeetingLocationName: chapter.defaultMeetingAddress
            ? locations.venueNameFor(venues, chapter.defaultMeetingAddress)
            : null,
        });
      }

      case "PUT /chapters/{chapterId}": {
        // Leaders ("Facilitators" in the UI) edit their own group's details
        // too - name, location, description, meeting address, images.
        // Active/inactive status stays Admin-only (its own endpoint below).
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        const b = body(event);
        const edits: chapters.ChapterEdits = {};
        for (const field of [
          "name",
          "city",
          "country",
          "language",
          "timezone",
          "logoUrl",
          "groupPhotoUrl",
        ] as const) {
          if (b[field] !== undefined) edits[field] = b[field] as string;
        }
        if (b.defaultMeetingAddress !== undefined) {
          edits.defaultMeetingAddress = b.defaultMeetingAddress as string | null;
        }
        if (b.meetingInstructions !== undefined) {
          edits.meetingInstructions = b.meetingInstructions as string | null;
        }
        if (b.description !== undefined) {
          edits.description = b.description as string | null;
        }
        if (b.stateProvince !== undefined) {
          edits.stateProvince = b.stateProvince as string | null;
        }
        if (b.donationUrl !== undefined) {
          edits.donationUrl = b.donationUrl as string | null;
        }
        if (b.lat !== undefined) edits.lat = Number(b.lat);
        if (b.lng !== undefined) edits.lng = Number(b.lng);

        const chapter = await toHttpError(() => chapters.updateChapter(p.chapterId!, edits), 404);
        await audit.record(userId, "chapter.update", chapter.id);
        await publishChapterOgSnapshot(chapter);
        // The group's name/photo also appear in its meetings' link previews.
        await publishMeetingOgSnapshots(chapter);
        return json(200, chapter);
      }

      case "GET /chapters/{chapterId}/photo-upload-url": {
        // Same tier as PUT /chapters/{chapterId} above - the logo/group
        // photo upload is part of editing the group's details.
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        const contentType = q.contentType === "image/png" ? "image/png" : "image/jpeg";
        return json(200, await createUploadUrl(`chapters/${p.chapterId}`, contentType));
      }

      case "GET /chapters/{chapterId}/membership": {
        // Read-only status check - does NOT create a membership. Lets the
        // web app show a "Join this chapter" prompt for a non-member
        // instead of ChapterChat.tsx's old behavior of silently joining
        // anyone who merely opened the page (a real reported bug: an
        // Admin who'd only ever clicked into a chapter to look around
        // turned up as a member of it).
        const m = await membership.getMembership(p.chapterId!, userId);
        if (!m) throw new HttpError(404, "Not a member of this chapter");
        return json(200, m);
      }

      case "POST /chapters/{chapterId}/membership": {
        const joined = await membership.joinChapter(
          p.chapterId!,
          userId,
          userName,
          myProfilePictureUrl,
        );
        await audit.recordActivity(userId, "chapter.join", p.chapterId!);
        return json(200, joined);
      }

      case "DELETE /chapters/{chapterId}/membership": {
        await membership.leaveChapter(p.chapterId!, userId);
        await audit.recordActivity(userId, "chapter.leave", p.chapterId!);
        return json(204, {});
      }

      case "GET /me/leaderships": {
        const list = await membership.listLeaderships(userId);
        return json(
          200,
          list.map((m) => m.chapterId),
        );
      }

      case "POST /me/devices": {
        // The mobile app (mobile/, web/src/lib/native.ts) registers this
        // phone's push token after sign-in - push/send.ts delivers every
        // notification to it from then on.
        const b = body(event);
        const platform = b.platform;
        const token = typeof b.token === "string" ? b.token.trim() : "";
        if ((platform !== "ios" && platform !== "android") || !token || token.length > 4096) {
          throw new HttpError(400, "platform (ios|android) and token are required");
        }
        await devices.registerDevice(userId, platform, token);
        return json(204, {});
      }

      case "DELETE /me/devices": {
        // Signing out of the app - this phone stops getting this user's
        // notifications.
        const token = (body(event).token as string | undefined)?.trim();
        if (!token) throw new HttpError(400, "token is required");
        await devices.removeDevice(userId, token);
        return json(204, {});
      }

      case "GET /me/pending-reports": {
        // Home.tsx's "Pending meeting reports" - recent meetings in every
        // chapter this caller Leads that still have no attendance count
        // (meetings.listPendingReports - the group photo is optional). Leaders only, not
        // every Admin: an Admin isn't the one running these meetings, and
        // network-wide this would be every chapter's backlog at once.
        const led = await membership.listLeaderships(userId);
        const perChapter = await Promise.all(
          led.map(async ({ chapterId }) => {
            const chapter = await chapters.getChapter(chapterId);
            if (!chapter || chapter.status === "inactive") return [];
            const pending = await meetings.listPendingReports(chapterId, chapter.timezone);
            return Promise.all(
              pending.map(async (m) => ({
                chapterId,
                chapterName: chapter.name,
                country: chapter.country,
                date: m.date,
                time: m.time,
                rsvpCount: await meetings.countRsvps(chapterId, m.date),
                // The current values, so Home.tsx's report popup opens
                // pre-filled with whatever half of the report is done.
                attendanceCount: m.materialized ? m.attendanceCount : null,
                photoUrl: (m.materialized && m.photoUrl) || null,
                attendanceReported: m.materialized && m.attendanceCount !== null,
                photoUploaded: m.materialized && Boolean(m.photoUrl),
              })),
            );
          }),
        );
        return json(
          200,
          perChapter.flat().sort((a, b) => b.date.localeCompare(a.date)),
        );
      }

      case "GET /me/pending-reviews": {
        // Home.tsx's "Pending reviews" - recent past meetings this caller
        // RSVP'd to (the only per-member attendance signal - see the
        // POST .../review route) and hasn't reviewed or dismissed yet.
        // Skips chapters they Lead: a Facilitator counts as RSVP'd to
        // every meeting they run (meetings.getRsvp), and their follow-up
        // is the report (GET /me/pending-reports), not rating themselves.
        const joined = await membership.listMemberships(userId);
        const cutoff = new Date(Date.now() - PENDING_REVIEW_DAYS * 24 * 60 * 60 * 1000)
          .toISOString()
          .slice(0, 10);
        const perChapter = await Promise.all(
          joined
            .filter((m) => m.role !== "leader")
            .map(async ({ chapterId }) => {
              const chapter = await chapters.getChapter(chapterId);
              if (!chapter || chapter.status === "inactive") return [];
              const past = (await meetings.listPastMeetings(chapterId, chapter.timezone)).filter(
                (m) => m.date >= cutoff,
              );
              const pending = await Promise.all(
                past.map(async (m) => {
                  const [rsvp, review, dismissed] = await Promise.all([
                    meetings.getRsvp(chapterId, m.date, userId),
                    reviews.getReview(chapterId, m.date, userId),
                    reviews.isReviewDismissed(chapterId, m.date, userId),
                  ]);
                  if (!rsvp || review || dismissed) return null;
                  return {
                    chapterId,
                    chapterName: chapter.name,
                    country: chapter.country,
                    date: m.date,
                    time: m.time,
                    photoUrl: m.photoUrl ?? null,
                    // For the "glad you enjoyed it" donation prompt shown
                    // once the review is in (PendingReviewModal.tsx).
                    donationUrl: chapter.donationUrl ?? null,
                  };
                }),
              );
              return pending.filter((r) => r !== null);
            }),
        );
        return json(
          200,
          perChapter.flat().sort((a, b) => b.date.localeCompare(a.date)),
        );
      }

      case "GET /me/notifications": {
        return json(200, await notifications.listNotifications(userId));
      }

      case "PUT /me/notifications/{id}/read": {
        await toHttpError(() => notifications.markRead(userId, p.id!), 404);
        return json(204, {});
      }

      case "DELETE /me/notifications/{id}": {
        await notifications.deleteNotification(userId, p.id!);
        return json(204, {});
      }

      case "GET /me/memberships": {
        const list = await membership.listMemberships(userId);
        return json(
          200,
          list.map((m) => m.chapterId),
        );
      }

      case "GET /me/profile": {
        const saved = await profile.getProfile(userId);
        // A phone/OTP account's Cognito "email" attribute is a synthetic,
        // non-deliverable placeholder (start-phone-signin.ts), never a
        // real fallback - same isPlaceholderEmail guard as admin/
        // users-repo.ts's realEmail, just against the JWT claim instead of
        // a ListUsers attribute.
        const claimEmail = claims.email as string | undefined;
        const emailFallback =
          claimEmail && !claimEmail.endsWith("@phone.invalid") ? claimEmail : undefined;
        return json(200, {
          userId,
          firstName: saved?.firstName || (claims.given_name as string | undefined) || "",
          lastName: saved?.lastName || (claims.family_name as string | undefined) || "",
          displayName: saved?.displayName || displayNameOf(claims),
          email: saved?.email || emailFallback || "",
          // Read-only - a phone/OTP account's sign-in identity, never
          // collected/edited as part of the profile form. null for a
          // Google account, which never has this claim.
          phone: phoneOf(claims),
          profilePictureUrl: saved?.profilePictureUrl ?? pictureOf(claims),
          // Distinguishes "this person chose this name" from "nothing's
          // been set, so this is just the JWT-derived fallback" - phone/
          // OTP accounts (SPEC.md's Users & Access Control) have no name
          // claim at all and fall back to the generic "Member", so
          // web/src/pages/PhoneLogin.tsx uses this to send a first-time
          // phone sign-in to set a real name/photo instead of silently
          // leaving them as "Member" everywhere.
          hasCustomDisplayName: Boolean(saved?.displayName),
          // Home.tsx's "Get Started" has already been seen completed once
          // - it doesn't show again (see UserProfile.onboardingCompletedAt).
          onboardingDone: Boolean(saved?.onboardingCompletedAt),
          // The first-open intro screens (UserProfile.introSeenAt).
          introSeen: Boolean(saved?.introSeenAt),
          // The app language they picked (web/src/i18n), null until they
          // choose one - the web app applies it on every device.
          language: saved?.language ?? null,
        });
      }

      case "POST /me/onboarding-complete": {
        await profile.markOnboardingCompleted(userId);
        return json(204, {});
      }

      case "POST /me/intro-seen": {
        await profile.markIntroSeen(userId);
        return json(204, {});
      }

      case "PUT /me/profile": {
        const b = body(event);
        const firstName = b.firstName as string | undefined;
        const lastName = b.lastName as string | undefined;
        const email = b.email as string | undefined;
        const profilePictureUrl = b.profilePictureUrl as string | undefined;
        const language = b.language as string | undefined;
        if (language !== undefined && !OG_LANGUAGES.includes(language as OgLanguage)) {
          throw new HttpError(400, `language must be one of ${OG_LANGUAGES.join(", ")}`);
        }
        const result = await profile.setProfile(userId, {
          firstName,
          lastName,
          email,
          profilePictureUrl,
          language,
        });
        // Which fields, not their values - the profile itself has those.
        const changed = [
          firstName !== undefined || lastName !== undefined ? "name" : null,
          email !== undefined ? "email" : null,
          profilePictureUrl !== undefined ? "photo" : null,
          language !== undefined ? "language" : null,
        ].filter(Boolean);
        if (changed.length > 0) {
          await audit.recordActivity(userId, "profile.update", changed.join(", "));
        }
        // A language-only change (LanguagePicker.tsx) touches nothing the
        // memberships show - skip rewriting every one of them.
        if (firstName === undefined && lastName === undefined && profilePictureUrl === undefined) {
          return json(200, result);
        }
        // Keeps the member list (ChapterMembersPanel.tsx) showing this
        // person's current name/photo everywhere they're already a
        // member, not just on messages/reviews sent after this edit.
        // Only displayName/profilePictureUrl are denormalized onto
        // Membership - email is intentionally never passed through here,
        // so it can't leak into anything a Leader/fellow Member can see.
        await membership.syncProfileToMemberships(userId, {
          userName: result.displayName,
          profilePictureUrl,
        });
        return json(200, result);
      }

      case "GET /me/profile/photo-upload-url": {
        const contentType = q.contentType === "image/png" ? "image/png" : "image/jpeg";
        return json(200, await createUploadUrl(`profiles/${userId}`, contentType));
      }

      case "GET /chapters/{chapterId}/facilitators": {
        // Any signed-in user, member of this group or not (ChapterChat.tsx's
        // Facilitators panel) - who runs a group helps decide whether to
        // join it. Name and photo only, never contact details or the rest
        // of the roster (that stays Leader/Admin-only, GET .../members),
        // and the name as "First L." - the same privacy rule chat follows
        // (web/src/lib/initials.ts's firstNameLastInitial).
        const leaders = await membership.listLeaders(p.chapterId!);
        return json(
          200,
          leaders
            .map((m) => ({
              userId: m.userId,
              userName: firstNameLastInitial(m.userName ?? "Facilitator"),
              profilePictureUrl: m.profilePictureUrl ?? null,
            }))
            .sort((a, b) => a.userName.localeCompare(b.userName)),
        );
      }

      case "GET /chapters/{chapterId}/members": {
        // Same tier as the RSVP list (requireLeaderOrAdmin, not
        // requireMember) - a member roster is oversight information, not
        // ordinary chapter content every Member should see.
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        return json(200, await membership.listMembers(p.chapterId!));
      }

      case "PUT /chapters/{chapterId}/leaders/{userId}": {
        requireAdmin(claims);
        const result = await toHttpError(
          () => membership.setRole(p.chapterId!, p.userId!, "leader"),
          404,
        );
        await audit.record(userId, "leader.appoint", `${p.chapterId}:${p.userId}`);
        const promotedChapter = await chapters.getChapter(p.chapterId!);
        await notifications.createNotification({
          userId: p.userId!,
          type: "role_elevated",
          // "Facilitator" is the UI's name for the leader role. Also the push
          // text; the inbox renders its own localized version with the
          // group's logo (web/src/pages/Notifications.tsx).
          title: `You're now a Facilitator of ${promotedChapter?.name ?? "a group"}`,
          link: `/chapters/${p.chapterId}`,
        });
        return json(200, result);
      }

      case "DELETE /chapters/{chapterId}/leaders/{userId}": {
        requireAdmin(claims);
        const result = await toHttpError(
          () => membership.setRole(p.chapterId!, p.userId!, "member"),
          404,
        );
        await audit.record(userId, "leader.remove", `${p.chapterId}:${p.userId}`);
        return json(200, result);
      }

      case "GET /chapters/{chapterId}/messages": {
        const { messages, nextCursor } = await chat.listMessagesSince(p.chapterId!, q.since);
        const { role, m } = await senderRoleFor(claims, p.chapterId!, userId);
        const visible = (
          role === "member" && m?.selfMuted
            ? messages.filter((msg) => msg.senderRole !== "member")
            : messages
        ).map(chat.redactDeleted);
        // A poll (`since` set) only returns new messages, so it also hands
        // back, as they are now, the messages edited or deleted in the last
        // few minutes - the client swaps those into what it already has
        // (or drops them, for `removed`). deletedIds is kept for app builds
        // from before edits existed. A first load needs neither: everything
        // there is already current and redacted.
        const changed = q.since
          ? (
              await chat.listRecentChanges(
                p.chapterId!,
                new Date(Date.now() - RECENT_DELETION_WINDOW_MS).toISOString(),
              )
            ).map(chat.redactDeleted)
          : [];
        const deletedIds = changed.filter((msg) => msg.deleted).map((msg) => msg.id);
        return json(200, {
          messages: visible.filter((msg) => !msg.removed),
          nextCursor,
          changed,
          deletedIds,
        });
      }

      case "DELETE /chapters/{chapterId}/messages/{messageId}": {
        // Your own message: gone for everyone. Someone else's: Facilitator/
        // Admin only, and it shows as "deleted by a moderator".
        const message = await chat.getMessage(p.chapterId!, p.messageId!);
        if (!message || message.deletedAt) throw new HttpError(404, "Message not found");
        const byAuthor = message.senderId === userId;
        if (!byAuthor) await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        await toHttpError(
          () => chat.deleteMessage(p.chapterId!, p.messageId!, userId, byAuthor),
          404,
        );
        if (!byAuthor) {
          await audit.record(userId, "message.delete", `${p.chapterId}:${p.messageId}`);
        }
        return json(204, {});
      }

      case "PUT /chapters/{chapterId}/messages/{messageId}": {
        await senderRoleFor(claims, p.chapterId!, userId);
        const message = await toHttpError(
          () => chat.editMessage(p.chapterId!, p.messageId!, userId, body(event).text as string),
          400,
        );
        return json(200, chat.redactDeleted(message));
      }

      case "POST /chapters/{chapterId}/messages": {
        const chapterId = p.chapterId!;
        const { role, m } = await senderRoleFor(claims, chapterId, userId);
        if (role !== "admin") {
          if (m?.mutedByLeader) throw new HttpError(403, "You have been muted");
          const chapter = await chapters.getChapter(chapterId);
          if (chapter?.mode === "announcement-only" && role !== "leader") {
            throw new HttpError(403, "This chapter is announcement-only");
          }
        }
        const message = await toHttpError(
          () =>
            chat.postMessage(
              chapterId,
              userId,
              userName,
              myProfilePictureUrl,
              role,
              body(event).text as string,
            ),
          400,
        );
        return json(201, message);
      }

      case "PUT /chapters/{chapterId}/mode": {
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        const mode = body(event).mode;
        if (mode !== "open" && mode !== "announcement-only") {
          throw new HttpError(400, "mode must be open or announcement-only");
        }
        await chapters.setChapterMode(p.chapterId!, mode);
        await audit.record(userId, "chapter.mode.set", `${p.chapterId}:${mode}`);
        return json(204, {});
      }

      case "PUT /chapters/{chapterId}/status": {
        // Admin-only, unlike mode above: whether a chapter is a going
        // concern at all is a network-level call (SPEC.md "Admins: create
        // and edit chapters"), not a per-chapter Leader's to make.
        requireAdmin(claims);
        const status = body(event).status;
        if (status !== "active" && status !== "inactive") {
          throw new HttpError(400, "status must be active or inactive");
        }
        await chapters.setChapterStatus(p.chapterId!, status);
        await audit.record(userId, "chapter.status.set", `${p.chapterId}:${status}`);
        return json(204, {});
      }

      case "PUT /chapters/{chapterId}/members/{userId}/mute": {
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        const muted = Boolean(body(event).muted);
        await toHttpError(() => membership.setMutedByLeader(p.chapterId!, p.userId!, muted), 404);
        await audit.record(
          userId,
          muted ? "member.mute" : "member.unmute",
          `${p.chapterId}:${p.userId}`,
        );
        return json(204, {});
      }

      case "POST /chapters/{chapterId}/members/{userId}/ban": {
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        await requireFeature("banishment");
        const target = await membership.getMembership(p.chapterId!, p.userId!);
        const b = body(event);
        await membership.banMember(
          p.chapterId!,
          p.userId!,
          target?.userName ?? "Member",
          userId,
          (b.reason as string | undefined) || null,
        );
        await audit.record(userId, "member.ban", `${p.chapterId}:${p.userId}`);
        return json(204, {});
      }

      case "DELETE /chapters/{chapterId}/members/{userId}/ban": {
        // Unban stays Admin-only, not Leader/Admin - a Leader who banned
        // someone in the heat of the moment shouldn't be able to quietly
        // undo it with no oversight; only banning itself is Leader-level.
        requireAdmin(claims);
        await requireFeature("banishment");
        await membership.unbanMember(p.chapterId!, p.userId!);
        await audit.record(userId, "member.unban", `${p.chapterId}:${p.userId}`);
        return json(204, {});
      }

      case "GET /chapters/{chapterId}/banned": {
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        await requireFeature("banishment");
        return json(200, await membership.listBanned(p.chapterId!));
      }

      case "POST /chapters/{chapterId}/reports": {
        await requireMember(claims, p.chapterId!, userId);
        await requireFeature("reporting");
        const b = body(event);
        const reportedUserId = b.reportedUserId as string;
        const target = await membership.getMembership(p.chapterId!, reportedUserId);
        const report = await reports.createReport({
          chapterId: p.chapterId!,
          reportedUserId,
          reportedUserName: target?.userName ?? "Member",
          reportedBy: userId,
          reportedByName: userName,
          reason: b.reason as string,
        });
        await audit.recordActivity(userId, "report.create", `${p.chapterId}:${reportedUserId}`);
        return json(201, report);
      }

      case "GET /chapters/{chapterId}/reports": {
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        await requireFeature("reporting");
        return json(200, await reports.listReports(p.chapterId!));
      }

      case "PUT /chapters/{chapterId}/reports/{id}/resolve": {
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        await requireFeature("reporting");
        const report = await toHttpError(
          () => reports.resolveReport(p.chapterId!, p.id!, userId),
          404,
        );
        await audit.record(userId, "report.resolve", `${p.chapterId}:${p.id}`);
        return json(200, report);
      }

      case "PUT /chapters/{chapterId}/self-mute": {
        const m = await membership.getMembership(p.chapterId!, userId);
        if (!m) throw new HttpError(404, "Join the chapter first");
        const selfMuted = Boolean(body(event).selfMuted);
        await membership.setSelfMuted(p.chapterId!, userId, selfMuted);
        await audit.recordActivity(
          userId,
          selfMuted ? "chat.self-mute" : "chat.self-unmute",
          p.chapterId!,
        );
        return json(204, {});
      }

      case "GET /chapters/{chapterId}/recurrence": {
        // No requireMember - fully public (infra/lib/constructs/api.ts's
        // publicRoutes), so even a signed-out visitor previewing/sharing
        // this chapter's link sees "meets every Thursday at 7pm".
        return json(200, (await meetings.getRecurrence(p.chapterId!)) ?? null);
      }

      case "PUT /chapters/{chapterId}/recurrence": {
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        const b = body(event);
        // instructions is only ever honored when the meetingInstructions
        // flag is on - silently dropped rather than rejecting the whole
        // request, since setting a recurrence at all isn't itself gated.
        const instructionsAllowed = (await flags.getFlags()).meetingInstructions;
        // Left out of the body = keep the series' current settings, so an
        // older client saving the schedule can't silently switch them off.
        const rsvpSettings =
          b.rsvpSettings === undefined
            ? ((await meetings.getRecurrence(p.chapterId!))?.rsvpSettings ?? null)
            : b.rsvpSettings === null
              ? null
              : await toHttpError(async () => parseRsvpSettings(b.rsvpSettings), 400);
        await meetings.setRecurrence({
          chapterId: p.chapterId!,
          dayOfWeek: Number(b.dayOfWeek),
          time: b.time as string,
          address: b.address as string,
          intervalWeeks: b.intervalWeeks !== undefined ? Number(b.intervalWeeks) : 1,
          startDate: (b.startDate as string | undefined) ?? new Date().toISOString().slice(0, 10),
          alternateDayOfWeek:
            b.alternateDayOfWeek !== undefined && b.alternateDayOfWeek !== null
              ? Number(b.alternateDayOfWeek)
              : null,
          instructions: instructionsAllowed ? (b.instructions as string | undefined) || null : null,
          rsvpSettings,
        });
        await audit.record(userId, "meeting.recurrence.set", p.chapterId!);
        // The new schedule's dates get their WhatsApp/etc. link previews.
        await publishMeetingOgSnapshots(p.chapterId!);
        return json(204, {});
      }

      case "DELETE /chapters/{chapterId}/recurrence": {
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        await meetings.removeRecurrence(p.chapterId!);
        await audit.record(userId, "meeting.recurrence.remove", p.chapterId!);
        return json(204, {});
      }

      case "GET /chapters/{chapterId}/meetings": {
        // No requireMember - fully public (infra/lib/constructs/api.ts's
        // publicRoutes), so a signed-out visitor previewing/sharing this
        // chapter's link sees the next meeting and its RSVP count too.
        const chapterForMeetings = await chapters.getChapter(p.chapterId!);
        // No chapter found is the same "nothing to show" as before this
        // needed a timezone - not a new 404, since this route never
        // checked chapter existence either (a bogus id just matched
        // nothing in listUpcomingMeetings' own query).
        if (!chapterForMeetings) return json(200, []);
        const daysAhead = parsePositiveInt(q.daysAhead);
        const [list, ruleForMeetings, venues] = await Promise.all([
          meetings.listUpcomingMeetings(p.chapterId!, chapterForMeetings.timezone, daysAhead),
          meetings.getRecurrence(p.chapterId!),
          locations.listLocations(p.chapterId!),
        ]);
        // Enriched per-caller so a Member can tell whether they've already
        // RSVP'd, and with the RSVP count (visible to everyone) - the RSVP
        // *list* itself stays Leader/Admin-only (SPEC.md's Meetings
        // section).
        // A Facilitator of this chapter is always rsvped (meetings/repo.ts's
        // leaderIds) - `facilitating` tells the web app to say so instead
        // of offering Withdraw.
        const withRsvp = await Promise.all(
          list.map(async (m) => {
            const rsvp = await meetings.getRsvp(p.chapterId!, m.date, userId);
            return {
              ...m,
              ...(await attendance.rsvpStateFor(
                m,
                ruleForMeetings,
                chapterForMeetings.timezone,
                userId,
              )),
              rsvped: Boolean(rsvp),
              facilitating: Boolean(rsvp?.facilitator),
              declined: Boolean(
                userId && (await tracking.getDecline(p.chapterId!, m.date, userId)),
              ),
              rsvpCount: await meetings.countRsvps(p.chapterId!, m.date),
              locationName: locations.venueNameFor(venues, m.address),
              // The topic live for *this meeting's own* week, not necessarily
              // "this week" - a meeting further out won't share the current
              // one once topics are ever scheduled ahead of time (today they
              // aren't, so this is null/"TBD" past the current week).
              effectiveTopic:
                (await topics.getEffectiveTopic(
                  p.chapterId!,
                  topicWeekId(new Date(`${m.date}T00:00:00Z`)),
                )) ?? null,
            };
          }),
        );
        return json(200, withRsvp);
      }

      case "GET /chapters/{chapterId}/nearby-meetings": {
        // No requireMember - same public tier as the meetings list above.
        // Home.tsx's "Find more meetings" link: the soonest upcoming
        // meeting from every other active chapter within a regional radius
        // of the caller's real location when given (lat/lng - the browser's
        // own geolocation, same optional-override pattern as GET
        // /chapters), else this chapter's own coordinates (see
        // meetings/nearby.ts).
        const origin = q.lat && q.lng ? { lat: Number(q.lat), lng: Number(q.lng) } : undefined;
        return json(200, await nearbyMeetings.listNearbyMeetings(p.chapterId!, origin));
      }

      case "GET /chapters/{chapterId}/meetings/past": {
        await requireMember(claims, p.chapterId!, userId);
        const chapterForPast = await chapters.getChapter(p.chapterId!);
        if (!chapterForPast) return json(200, []);
        const limit = parsePositiveInt(q.limit);
        const list = await meetings.listPastMeetings(p.chapterId!, chapterForPast.timezone, limit);
        // A meeting's own topic is matched to the catalog by name (the same
        // way GET .../meetings/{date} does) for its picture - one catalog
        // read for the whole list.
        const catalog = list.some((m) => m.topic) ? await topicCatalog.listTopics() : [];
        const catalogImage = (name: string) =>
          catalog.find((e) => e.name.trim().toLowerCase() === name.trim().toLowerCase())
            ?.imageUrl ?? null;
        const withReviews = await Promise.all(
          list.map(async (m) => {
            // No topic of its own: the weekly topic that week instead, so
            // PastMeetingsPanel.tsx can title (and picture) every row.
            const weekly = m.topic
              ? undefined
              : await topics.getEffectiveTopic(
                  p.chapterId!,
                  topicWeekId(new Date(`${m.date}T00:00:00Z`)),
                );
            return {
              ...m,
              reviews: await reviews.listReviewsForMeeting(p.chapterId!, m.date),
              // Only a member who RSVP'd can rate/review this meeting (see
              // POST .../review's matching check) - the caller's own web
              // client needs this to know whether to show that form at all.
              rsvped: Boolean(await meetings.getRsvp(p.chapterId!, m.date, userId)),
              weeklyTopic: weekly?.text ?? null,
              topicImageUrl: m.topic ? catalogImage(m.topic) : (weekly?.imageUrl ?? null),
            };
          }),
        );
        return json(200, withReviews);
      }

      case "GET /chapters/{chapterId}/meetings/{date}": {
        // No requireMember - same fully-public tier as the upcoming-
        // meetings list and recurrence rule (infra/lib/constructs/api.ts's
        // publicRoutes) - a shared meeting link needs to work for a
        // signed-out recipient. Serves MeetingDetail.tsx, the single
        // meeting's own deep-linkable page.
        const meeting = await meetings.getMeetingOrVirtual(p.chapterId!, p.date!);
        if (!meeting) throw new HttpError(404, "Meeting not found");
        // A past meeting's reviews/attendance are member content, not part
        // of the "browse upcoming meetings" surface a signed-out visitor
        // gets - same 404 as not-found, rather than a distinguishable 403,
        // so this doesn't reveal whether a given past date exists either.
        // Only fetches the chapter (for its timezone) when it might
        // actually matter - the common signed-in case never needs it.
        if (!userId) {
          const chapterForVisibility = await chapters.getChapter(p.chapterId!);
          if (
            chapterForVisibility &&
            hasMeetingStarted(meeting.date, meeting.time, chapterForVisibility.timezone)
          ) {
            throw new HttpError(404, "Meeting not found");
          }
        }
        // Falls back to that week's effective weekly topic (global publish,
        // or the chapter's own override - topics/repo.ts's same precedence
        // TopicBanner already uses) when nobody's tagged this specific
        // meeting with its own topic - otherwise a virtual/not-yet-
        // materialized recurring occurrence, or one materialized before a
        // topic was set on it, shows "TBD" even the week its chapter's
        // Weekly Topic was published. Keyed off the meeting's own date, not
        // today, so this also works for a past meeting (looks up whatever
        // was live that week) and doesn't reach ahead for a meeting several
        // weeks out.
        const hasOwnTopic = meeting.materialized && Boolean(meeting.topic);
        let effectiveTopic = hasOwnTopic
          ? null
          : ((await topics.getEffectiveTopic(
              p.chapterId!,
              topicWeekId(new Date(`${p.date!}T00:00:00Z`)),
            )) ?? null);
        // Same redaction as GET .../topic - jumpOffQuestions is the one
        // field a fully anonymous caller doesn't get (infra/lib/
        // constructs/api.ts's publicRoutes).
        if (!userId && effectiveTopic) {
          effectiveTopic = { ...effectiveTopic, jumpOffQuestions: null };
        }
        // A meeting tagged with its own topic shows that topic's catalog
        // image/questions, matched by name - looked up here
        // rather than by the page fetching the whole catalog, which plain
        // Members can't (GET /topic-catalog). Same anonymous redaction.
        let topicDetail: {
          imageUrl: string | null;
          jumpOffQuestions: string | null;
        } | null = null;
        if (hasOwnTopic && meeting.materialized && meeting.topic) {
          const wanted = meeting.topic.trim().toLowerCase();
          const entry = (await topicCatalog.listTopics()).find(
            (t) => t.name.trim().toLowerCase() === wanted,
          );
          if (entry) {
            topicDetail = {
              imageUrl: entry.imageUrl,
              jumpOffQuestions: userId ? entry.jumpOffQuestions : null,
            };
          }
        }
        const rsvp = await meetings.getRsvp(p.chapterId!, p.date!, userId);
        const [chapterForState, ruleForState, venuesForMeeting] = await Promise.all([
          chapters.getChapter(p.chapterId!),
          meetings.getRecurrence(p.chapterId!),
          locations.listLocations(p.chapterId!),
        ]);
        const rsvpState = await attendance.rsvpStateFor(
          meeting,
          ruleForState,
          chapterForState?.timezone,
          userId,
        );
        // The post-meeting attendance photo (photoUrl, set via
        // MeetingReportForm after the meeting's over) is narrower than the
        // rest of this page: only this chapter's Admins/Leaders and
        // whoever RSVP'd to this specific meeting get to see it - everyone
        // else (a non-member, or a member who just didn't RSVP) falls back
        // to the hero image chain instead (MeetingDetail.tsx's heroImage).
        // Only looks up membership when it might actually change the
        // answer - most requests are either already privileged (rsvp'd/
        // Admin) or have no photo to redact in the first place.
        let canSeeAttendancePhoto = Boolean(rsvp) || isAdmin(claims);
        if (!canSeeAttendancePhoto && userId && meeting.materialized && meeting.photoUrl) {
          const viewerMembership = await membership.getMembership(p.chapterId!, userId);
          canSeeAttendancePhoto = viewerMembership?.role === "leader";
        }
        return json(200, {
          ...meeting,
          ...(meeting.materialized && meeting.photoUrl && !canSeeAttendancePhoto
            ? { photoUrl: null }
            : {}),
          ...rsvpState,
          rsvped: Boolean(rsvp),
          facilitating: Boolean(rsvp?.facilitator),
          declined: Boolean(userId && (await tracking.getDecline(p.chapterId!, p.date!, userId))),
          rsvpCount: await meetings.countRsvps(p.chapterId!, p.date!),
          locationName: locations.venueNameFor(venuesForMeeting, meeting.address),
          reviews: await reviews.listReviewsForMeeting(p.chapterId!, p.date!),
          effectiveTopic,
          topicDetail,
        });
      }

      case "DELETE /chapters/{chapterId}/meetings/{date}": {
        // Leader/Admin "cancel an upcoming meeting" - deliberately
        // narrower than /admin/meetings/delete (that one's Admin-only,
        // network-wide, and fine with removing past history; this one is
        // scoped to a single chapter's own Leaders/Admins and only ever
        // cancels something that hasn't happened yet). A soft cancel (see
        // Meeting.status), not a delete - meetings.cancelMeeting keeps the
        // item so a direct link (e.g. the notification this fires) still
        // resolves.
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        const [meetingForCancel, chapterForCancel] = await Promise.all([
          meetings.getMeetingOrVirtual(p.chapterId!, p.date!),
          chapters.getChapter(p.chapterId!),
        ]);
        if (
          meetingForCancel &&
          chapterForCancel &&
          hasMeetingStarted(p.date!, meetingForCancel.time, chapterForCancel.timezone)
        ) {
          throw new HttpError(400, "Only an Admin can remove a past meeting, from /admin/meetings");
        }
        await toHttpError(() => cancelAndNotify(p.chapterId!, p.date!, userId), 400);
        return json(204, {});
      }

      case "PUT /chapters/{chapterId}/meetings/{date}": {
        // Leader/Admin edit of an upcoming meeting (EditMeeting.tsx) - same
        // chapter-scoped, future-only tier as cancel above. Materializes a
        // still-virtual recurring occurrence if needed (ensureMeeting). A
        // new `date` moves it (meetings.moveMeeting); the other fields edit
        // it in place.
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        const [meetingForEdit, chapterForEdit] = await Promise.all([
          meetings.getMeetingOrVirtual(p.chapterId!, p.date!),
          chapters.getChapter(p.chapterId!),
        ]);
        if (
          meetingForEdit &&
          chapterForEdit &&
          hasMeetingStarted(p.date!, meetingForEdit.time, chapterForEdit.timezone)
        ) {
          throw new HttpError(400, "Can't edit a past meeting");
        }

        const b = body(event);
        // Special instructions are always editable on a single meeting
        // (EditMeeting.tsx) - the meetingInstructions flag only gates them
        // on the schedule/one-off forms.
        const edits: meetings.MeetingEdits = {};
        if (b.time !== undefined) edits.time = b.time as string;
        if (b.address !== undefined) edits.address = b.address as string;
        if (b.topic !== undefined) edits.topic = ((b.topic as string | null) ?? "").trim() || null;
        if (b.instructions !== undefined) {
          edits.instructions = (b.instructions as string | undefined) || null;
        }
        if (b.imageUrl !== undefined) {
          edits.imageUrl = (b.imageUrl as string | null) || null;
        }
        if (b.rsvpSettings !== undefined) {
          edits.rsvpSettings =
            b.rsvpSettings === null
              ? null
              : await toHttpError(async () => parseRsvpSettings(b.rsvpSettings), 400);
        }
        const newDate = typeof b.date === "string" && b.date !== p.date ? b.date : null;
        if (newDate && !/^\d{4}-\d{2}-\d{2}$/.test(newDate)) {
          throw new HttpError(400, "Date must be YYYY-MM-DD");
        }

        const meeting = await toHttpError(
          () =>
            newDate
              ? meetings.moveMeeting(p.chapterId!, p.date!, newDate, edits)
              : meetings.updateMeetingDetails(p.chapterId!, p.date!, edits),
          400,
        );
        if (newDate) await tracking.moveWaitlist(p.chapterId!, p.date!, newDate);
        await audit.record(
          userId,
          newDate ? "meeting.move" : "meeting.update",
          newDate ? `${p.chapterId}:${p.date}->${newDate}` : `${p.chapterId}:${p.date}`,
        );
        // The old date's link previews as canceled; the new one gets its own.
        const oldItem = newDate ? await meetings.getMeeting(p.chapterId!, p.date!) : undefined;
        await publishMeetingOgSnapshots(
          p.chapterId!,
          oldItem ? { ...oldItem, materialized: true } : undefined,
        );
        // Everyone who'd RSVP'd (their RSVPs moved with it) hears about it,
        // with a link to the meeting where it now is - except when nothing
        // that actually affects attending changed (e.g. a new picture
        // alone). A whitelist, not a blacklist of cosmetic fields: a new
        // MeetingEdits field added above defaults to *not* notifying until
        // it's deliberately added here, so forgetting to update this set
        // fails quiet (no spurious push/SMS) rather than failing loud.
        const NOTIFIABLE_EDIT_FIELDS: ReadonlySet<keyof meetings.MeetingEdits> = new Set([
          "time",
          "address",
          "topic",
          "instructions",
        ]);
        const notifiable =
          newDate ||
          Object.keys(edits).some((k) =>
            NOTIFIABLE_EDIT_FIELDS.has(k as keyof meetings.MeetingEdits),
          );
        if (!notifiable) return json(200, meeting);
        await notifyRsvpdMembers(meeting.chapterId, meeting.date, userId, (chapterName) => ({
          type: "meeting_changed",
          title: newDate
            ? `${chapterName}'s meeting on ${p.date} moved to ${newDate}`
            : `${chapterName}'s meeting on ${p.date} was updated`,
          body: `${meeting.date} at ${meeting.time} — ${meeting.address}`,
        }));
        return json(200, meeting);
      }

      case "POST /chapters/{chapterId}/meetings/{date}/review": {
        await requireMember(claims, p.chapterId!, userId);
        // A review is self-reported "I was there," so it needs some real
        // signal behind it - RSVP is the only per-member one that exists
        // (attendanceCount is a Leader-reported headcount for the whole
        // meeting, not per-member). Imperfect (RSVP is known unreliable -
        // SPEC.md's Meetings section - someone could RSVP and not show, or
        // attend without RSVPing), but the alternative is no gate at all.
        const rsvped = await meetings.getRsvp(p.chapterId!, p.date!, userId);
        if (!rsvped) {
          throw new HttpError(403, "Only members who RSVP'd can rate and review this meeting");
        }
        // One review per member per meeting, and it can't be edited after.
        if (await reviews.getReview(p.chapterId!, p.date!, userId)) {
          throw new HttpError(409, "You've already reviewed this meeting");
        }
        const b = body(event);
        const rating = Number(b.rating);
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
          throw new HttpError(400, "rating must be an integer from 1 to 5");
        }
        const review = await toHttpError(
          () =>
            reviews.submitReview(
              p.chapterId!,
              p.date!,
              userId,
              userName,
              rating as 1 | 2 | 3 | 4 | 5,
              (b.comment as string | undefined) ?? "",
            ),
          400,
        );
        await audit.recordActivity(userId, "meeting.review", `${p.chapterId}:${p.date}`);
        return json(200, review);
      }

      case "POST /chapters/{chapterId}/meetings/{date}/review/dismiss": {
        // Home.tsx's "Dismiss" on a pending review - hides it from
        // GET /me/pending-reviews for good. Reviewing later from the
        // meeting's own page still works; this only stops the nudge.
        await requireMember(claims, p.chapterId!, userId);
        await reviews.dismissReview(p.chapterId!, p.date!, userId);
        return json(204, {});
      }

      case "POST /chapters/{chapterId}/meetings": {
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        const b = body(event);
        const instructionsAllowed = (await flags.getFlags()).meetingInstructions;
        const meeting = await toHttpError(
          () =>
            meetings.createManualMeeting(
              p.chapterId!,
              b.date as string,
              b.time as string,
              b.address as string,
              b.topic as string | undefined,
              instructionsAllowed ? (b.instructions as string | undefined) || null : null,
              b.rsvpSettings ? parseRsvpSettings(b.rsvpSettings) : null,
            ),
          400,
        );
        await audit.record(userId, "meeting.create", `${p.chapterId}:${meeting.date}`);
        await publishMeetingOgSnapshots(p.chapterId!);
        return json(201, meeting);
      }

      case "POST /chapters/{chapterId}/meetings/{date}/rsvp": {
        if (!isAdmin(claims)) {
          const m = await membership.getMembership(p.chapterId!, userId);
          if (!m) throw new HttpError(403, "Join the chapter first");
        }
        // A past meeting can be viewed (reviewed, rated) but not joined -
        // the frontend already hides the Attend button once isPast, this
        // is the same check server-side so a direct call (or a race right
        // at the meeting's start) can't RSVP to one that's already begun.
        const [meetingForRsvp, chapterForRsvp] = await Promise.all([
          meetings.getMeetingOrVirtual(p.chapterId!, p.date!),
          chapters.getChapter(p.chapterId!),
        ]);
        if (
          meetingForRsvp &&
          chapterForRsvp &&
          hasMeetingStarted(p.date!, meetingForRsvp.time, chapterForRsvp.timezone)
        ) {
          throw new HttpError(400, "Can't RSVP to a past meeting");
        }
        // Spots, waitlist and the RSVP cutoff (RsvpSettings - all off by
        // default, in which case this is the plain RSVP it always was).
        const rsvpCtx = await attendance.meetingContext(p.chapterId!, p.date!);
        const existingRsvp = await meetings.getRsvp(p.chapterId!, p.date!, userId);
        let rsvpStatus: "going" | "waitlisted" = "going";
        if (!existingRsvp && rsvpCtx) {
          const { settings, meeting: m, timeZone } = rsvpCtx;
          if (rsvpsClosed(settings, m.date, m.time, timeZone)) {
            throw new HttpError(400, "RSVPs for this meeting are closed");
          }
          if (settings.capacity !== null) {
            const going = await meetings.listGoingMemberRsvps(p.chapterId!, p.date!);
            if (going.length >= settings.capacity) {
              if (!settings.waitlist) throw new HttpError(409, "This meeting is full");
              rsvpStatus = "waitlisted";
            }
          }
        }
        const now = new Date();
        if (rsvpStatus === "waitlisted") {
          if (!(await tracking.getWaitlistEntry(p.chapterId!, p.date!, userId))) {
            await tracking.joinWaitlist(p.chapterId!, p.date!, userId);
            await tracking.logRsvpEvent({
              chapterId: p.chapterId!,
              date: p.date!,
              userId,
              action: "waitlisted",
              at: now.toISOString(),
              hoursBefore: attendance.hoursBefore(rsvpCtx, now),
            });
            await audit.recordActivity(userId, "meeting.waitlist.join", `${p.chapterId}:${p.date}`);
          }
          await tracking.clearDecline(p.chapterId!, p.date!, userId);
          return json(200, { status: "waitlisted" });
        }
        await toHttpError(() => meetings.rsvp(p.chapterId!, p.date!, userId), 400);
        await tracking.clearDecline(p.chapterId!, p.date!, userId);
        if (!existingRsvp) {
          await tracking.logRsvpEvent({
            chapterId: p.chapterId!,
            date: p.date!,
            userId,
            action: "going",
            at: now.toISOString(),
            hoursBefore: attendance.hoursBefore(rsvpCtx, now),
          });
          await audit.recordActivity(userId, "meeting.rsvp", `${p.chapterId}:${p.date}`);
        }
        // The "is meeting this week - RSVP" reminder (jobs/send-meeting-
        // reminders.ts) is moot once they've RSVP'd - clear it from their
        // inbox. Same id the job wrote it under; a no-op if none was sent.
        await notifications.deleteNotification(userId, `meeting-reminder-${p.chapterId}-${p.date}`);
        await notifications.deleteNotification(userId, `meeting-today-${p.chapterId}-${p.date}`);
        return json(204, {});
      }

      case "DELETE /chapters/{chapterId}/meetings/{date}/rsvp": {
        // Withdraws whichever they have - a place on the waitlist, or the
        // RSVP itself - and logs it, so the cancellation (and how close to
        // the start it came) stays in their history.
        // ?notGoing=1 is RSVP "No": the same withdrawal, then their answer
        // is kept (tracking.decline) so Facilitators can tell "can't make
        // it" from "hasn't answered". A Facilitator always attends, so
        // theirs isn't kept.
        const notGoing = q.notGoing === "1";
        const recordNotGoing = async () => {
          if (!notGoing) return;
          if ((await meetings.getRsvp(p.chapterId!, p.date!, userId))?.facilitator) return;
          await tracking.decline(p.chapterId!, p.date!, userId);
        };
        const now = new Date();
        const cancelCtx = await attendance.meetingContext(p.chapterId!, p.date!);
        const before = attendance.hoursBefore(cancelCtx, now);
        if (await tracking.getWaitlistEntry(p.chapterId!, p.date!, userId)) {
          await tracking.leaveWaitlist(p.chapterId!, p.date!, userId);
          await tracking.logRsvpEvent({
            chapterId: p.chapterId!,
            date: p.date!,
            userId,
            action: "left_waitlist",
            at: now.toISOString(),
            hoursBefore: before,
          });
          await audit.recordActivity(userId, "meeting.waitlist.leave", `${p.chapterId}:${p.date}`);
          await recordNotGoing();
          return json(204, {});
        }
        const cancelled = await meetings.getRsvp(p.chapterId!, p.date!, userId);
        await meetings.cancelRsvp(p.chapterId!, p.date!, userId);
        if (cancelled) {
          await audit.recordActivity(userId, "meeting.rsvp.cancel", `${p.chapterId}:${p.date}`);
        }
        if (cancelled && !cancelled.facilitator) {
          await tracking.logRsvpEvent({
            chapterId: p.chapterId!,
            date: p.date!,
            userId,
            action: "cancelled",
            at: now.toISOString(),
            hoursBefore: before,
            late:
              before !== null &&
              cancelCtx !== undefined &&
              before < cancelCtx.settings.lateCancelHours,
          });
          if (cancelCtx) await attendance.fillOpenSpot(p.chapterId!, p.date!, cancelCtx);
        }
        await recordNotGoing();
        return json(204, {});
      }

      case "GET /chapters/{chapterId}/meetings/{date}/rsvps": {
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        const rsvps = await meetings.listRsvps(p.chapterId!, p.date!);
        const withNames = await Promise.all(
          rsvps.map(async (r) => ({
            ...r,
            // Membership.userName is denormalized at join time (and kept in
            // sync via syncProfileToMemberships) - same source ChatMessage's
            // sender name uses, so a Facilitator sees the same name here
            // they'd recognize from chat, not a raw Cognito sub.
            userName:
              (await membership.getMembership(p.chapterId!, r.userId))?.userName ?? "Member",
          })),
        );
        return json(200, withNames);
      }

      case "PUT /chapters/{chapterId}/meetings/{date}/attendance": {
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        const b = body(event);
        const meeting = await toHttpError(
          () =>
            meetings.reportAttendance(p.chapterId!, p.date!, {
              attendanceCount: Number(b.attendanceCount),
              photoUrl: b.photoUrl as string | undefined,
            }),
          400,
        );
        await audit.record(userId, "meeting.attendance.report", `${p.chapterId}:${p.date}`);
        return json(200, meeting);
      }

      case "GET /chapters/{chapterId}/meetings/{date}/rsvp-queue": {
        // RsvpQueue.tsx - who's going, who's waiting and who cancelled
        // (and when), each with their last 8 meetings. Facilitators/Admins
        // only: this is the reliability record members are never shown.
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        const ctx = await attendance.meetingContext(p.chapterId!, p.date!);
        if (!ctx) throw new HttpError(404, "Meeting not found");
        const [history, goingRsvps, waitlist] = await Promise.all([
          attendance.chapterHistory(p.chapterId!, ctx.timeZone, HISTORY_STRIP_MEETINGS),
          meetings.listGoingMemberRsvps(p.chapterId!, p.date!),
          tracking.listWaitlist(p.chapterId!, p.date!),
        ]);
        const historyOf = (id: string) => historyFor(history, id);
        const goingIds = new Set(goingRsvps.map((r) => r.userId));
        const waitingIds = new Set(waitlist.map((w) => w.userId));
        const meetingLogs = history.logs.filter((l) => l.date === p.date);
        const cancelled = [...new Set(meetingLogs.map((l) => l.userId))]
          .filter((id) => !goingIds.has(id) && !waitingIds.has(id))
          .map((id) => {
            const mine = meetingLogs.filter((l) => l.userId === id);
            const last = [...mine].reverse().find((l) => l.action === "cancelled");
            return last
              ? {
                  userId: id,
                  userName: history.names.get(id) ?? "Member",
                  firstRsvpAt: firstRsvpAt(meetingLogs, id, p.date!),
                  cancelledAt: last.at,
                  hoursBefore: last.hoursBefore,
                  late: Boolean(last.late),
                  history: historyOf(id),
                }
              : null;
          })
          .filter((c) => c !== null)
          .sort((a, b) => b.cancelledAt.localeCompare(a.cancelledAt));
        return json(200, {
          settings: ctx.settings,
          historyDates: history.meetings.map((m) => m.date),
          going: goingRsvps
            .map((r) => ({
              userId: r.userId,
              userName: history.names.get(r.userId) ?? "Member",
              rsvpAt: firstRsvpAt(meetingLogs, r.userId, p.date!) ?? r.rsvpAt,
              history: historyOf(r.userId),
            }))
            .sort((a, b) => a.rsvpAt.localeCompare(b.rsvpAt)),
          waitlist: waitlist.map((w, i) => ({
            userId: w.userId,
            userName: history.names.get(w.userId) ?? "Member",
            joinedAt: w.joinedAt,
            position: i + 1,
            history: historyOf(w.userId),
          })),
          cancelled,
        });
      }

      case "POST /chapters/{chapterId}/meetings/{date}/waitlist/{userId}/promote": {
        // "Give spot" - a Facilitator's pick from the waitlist, even past
        // capacity (they know the regulars who'll actually come).
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        if (!(await tracking.getWaitlistEntry(p.chapterId!, p.date!, p.userId!))) {
          throw new HttpError(404, "That member isn't on the waitlist");
        }
        const ctx = await attendance.meetingContext(p.chapterId!, p.date!);
        await toHttpError(
          () => attendance.promoteFromWaitlist(p.chapterId!, p.date!, p.userId!, ctx, userId),
          400,
        );
        await audit.record(
          userId,
          "meeting.waitlist.promote",
          `${p.chapterId}:${p.date}:${p.userId}`,
        );
        return json(204, {});
      }

      case "GET /chapters/{chapterId}/meetings/{date}/check-in": {
        // CheckIn.tsx - everyone going (Facilitators aside), the waitlist,
        // walk-ins already checked in, and the rest of the group to add a
        // walk-in from.
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        const ctx = await attendance.meetingContext(p.chapterId!, p.date!);
        if (!ctx) throw new HttpError(404, "Meeting not found");
        const [history, goingRsvps, waitlist, checkIns, members] = await Promise.all([
          attendance.chapterHistory(p.chapterId!, ctx.timeZone, HISTORY_STRIP_MEETINGS),
          meetings.listGoingMemberRsvps(p.chapterId!, p.date!),
          tracking.listWaitlist(p.chapterId!, p.date!),
          tracking.listCheckIns(p.chapterId!, p.date!),
          membership.listMembers(p.chapterId!),
        ]);
        const statusOf = (id: string) => checkIns.find((c) => c.userId === id)?.status ?? null;
        const person = (id: string) => ({
          userId: id,
          userName: history.names.get(id) ?? "Member",
          status: statusOf(id),
          summary: historyFor(history, id).summary,
        });
        const listed = new Set([
          ...goingRsvps.map((r) => r.userId),
          ...waitlist.map((w) => w.userId),
        ]);
        return json(200, {
          settings: ctx.settings,
          finishedAt: ctx.meeting.materialized ? (ctx.meeting.checkInFinishedAt ?? null) : null,
          going: goingRsvps
            .map((r) => person(r.userId))
            .sort((a, b) => a.userName.localeCompare(b.userName)),
          waitlist: waitlist.map((w) => person(w.userId)),
          walkIns: checkIns.filter((c) => !listed.has(c.userId)).map((c) => person(c.userId)),
          others: members
            .filter((m) => m.role !== "leader" && !listed.has(m.userId) && !statusOf(m.userId))
            .map((m) => ({ userId: m.userId, userName: m.userName ?? "Member" }))
            .sort((a, b) => a.userName.localeCompare(b.userName)),
        });
      }

      case "PUT /chapters/{chapterId}/meetings/{date}/check-in/{userId}": {
        // One tap on CheckIn.tsx - checks someone in ({here: true}) or
        // undoes it ({here: false}).
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        const ctx = await attendance.meetingContext(p.chapterId!, p.date!);
        if (!ctx) throw new HttpError(404, "Meeting not found");
        if (!ctx.settings.checkIn) {
          throw new HttpError(400, "Check-in isn't turned on for this meeting");
        }
        if (body(event).here === true) {
          const item = await tracking.setCheckIn(p.chapterId!, p.date!, p.userId!, "here", userId);
          await tracking.logRsvpEvent({
            chapterId: p.chapterId!,
            date: p.date!,
            userId: p.userId!,
            action: "checked_in",
            at: item.at,
            hoursBefore: attendance.hoursBefore(ctx),
            by: userId,
          });
        } else {
          await tracking.removeCheckIn(p.chapterId!, p.date!, p.userId!);
        }
        return json(204, {});
      }

      case "POST /chapters/{chapterId}/meetings/{date}/check-in/finish": {
        // NoShows.tsx's Save - everyone going who wasn't checked in gets
        // the outcome picked for them (no-show unless excused or "was
        // here"), and the headcount becomes the meeting's attendance.
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        const ctx = await attendance.meetingContext(p.chapterId!, p.date!);
        if (!ctx) throw new HttpError(404, "Meeting not found");
        if (!ctx.settings.checkIn) {
          throw new HttpError(400, "Check-in isn't turned on for this meeting");
        }
        const outcomes = (body(event).outcomes ?? {}) as Record<string, unknown>;
        const [goingRsvps, existing] = await Promise.all([
          meetings.listGoingMemberRsvps(p.chapterId!, p.date!),
          tracking.listCheckIns(p.chapterId!, p.date!),
        ]);
        const here = new Set(existing.filter((c) => c.status === "here").map((c) => c.userId));
        let noShows = 0;
        for (const r of goingRsvps) {
          if (here.has(r.userId)) continue;
          const pick = outcomes[r.userId];
          const status = pick === "here" || pick === "excused" ? pick : "no_show";
          const item = await tracking.setCheckIn(p.chapterId!, p.date!, r.userId, status, userId);
          if (status === "here") here.add(r.userId);
          if (status === "no_show") noShows += 1;
          await tracking.logRsvpEvent({
            chapterId: p.chapterId!,
            date: p.date!,
            userId: r.userId,
            action: status === "here" ? "checked_in" : status,
            at: item.at,
            hoursBefore: attendance.hoursBefore(ctx),
            by: userId,
          });
        }
        await toHttpError(
          () => meetings.reportAttendance(p.chapterId!, p.date!, { attendanceCount: here.size }),
          400,
        );
        await meetings.markCheckInFinished(p.chapterId!, p.date!);
        await audit.record(userId, "meeting.checkin.finish", `${p.chapterId}:${p.date}`);
        return json(200, { attendanceCount: here.size, noShows });
      }

      case "GET /chapters/{chapterId}/rsvp-report": {
        // RsvpReport.tsx - every member who RSVP'd in the last N meetings,
        // with their record and when they tend to cancel.
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        const chapter = await chapters.getChapter(p.chapterId!);
        if (!chapter) throw new HttpError(404, "Group not found");
        const count = Math.min(parsePositiveInt(q.meetings) ?? 12, 52);
        const history = await attendance.chapterHistory(p.chapterId!, chapter.timezone, count);
        return json(200, {
          meetings: history.meetings,
          members: [...history.histories.entries()]
            .map(([id, h]) => ({ userId: id, userName: history.names.get(id) ?? "Member", ...h }))
            .filter((m) => m.summary.total > 0)
            .sort(
              (a, b) =>
                b.summary.noShows +
                  b.summary.lateCancels -
                  (a.summary.noShows + a.summary.lateCancels) ||
                a.userName.localeCompare(b.userName),
            ),
        });
      }

      case "GET /chapters/{chapterId}/rsvp-export": {
        // The report's "Download CSV" - the raw log (every RSVP change)
        // and one row per member per meeting; the web app writes the CSV.
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        const chapter = await chapters.getChapter(p.chapterId!);
        if (!chapter) throw new HttpError(404, "Group not found");
        const count = Math.min(parsePositiveInt(q.meetings) ?? 12, 52);
        const history = await attendance.chapterHistory(p.chapterId!, chapter.timezone, count);
        const from = history.meetings[0]?.date ?? "9999-12-31";
        const nameOf = (id: string) => history.names.get(id) ?? "Member";
        return json(200, {
          timeZone: chapter.timezone,
          events: history.logs
            .filter((l) => l.date >= from)
            .map((l) => ({ ...l, userName: nameOf(l.userId) })),
          rows: history.meetings.flatMap((m, i) =>
            [...history.histories.entries()]
              .filter(([, h]) => h.outcomes[i] !== "none")
              .map(([id, h]) => {
                const mine = history.logs.filter((l) => l.userId === id && l.date === m.date);
                const cancel = [...mine].reverse().find((l) => l.action === "cancelled");
                return {
                  userName: nameOf(id),
                  date: m.date,
                  time: m.time,
                  firstRsvpAt: firstRsvpAt(mine, id, m.date),
                  cancelledAt: cancel?.at ?? null,
                  hoursBefore: cancel?.hoursBefore ?? null,
                  outcome: h.outcomes[i],
                };
              }),
          ),
        });
      }

      case "GET /chapters/{chapterId}/members/{userId}/rsvp-history": {
        // MemberHistoryModal.tsx - one member's RSVP timeline in this group.
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        const chapter = await chapters.getChapter(p.chapterId!);
        if (!chapter) throw new HttpError(404, "Group not found");
        const [history, member, note] = await Promise.all([
          attendance.chapterHistory(p.chapterId!, chapter.timezone, 12, p.userId!),
          membership.getMembership(p.chapterId!, p.userId!),
          tracking.getMemberNote(p.chapterId!, p.userId!),
        ]);
        const dates = [...new Set(history.logs.map((l) => l.date))].sort().reverse().slice(0, 12);
        const timeline = await Promise.all(
          dates.map(async (date) => {
            const [meeting, checkIns, current] = await Promise.all([
              meetings.getMeetingOrVirtual(p.chapterId!, date),
              tracking.listCheckIns(p.chapterId!, date),
              meetings.getRsvp(p.chapterId!, date, p.userId!),
            ]);
            const events = history.logs.filter((l) => l.date === date);
            const time = meeting?.time ?? "00:00";
            return {
              date,
              time,
              outcome: outcomeFor(
                { date, started: hasMeetingStarted(date, time, chapter.timezone) },
                events,
                checkIns.find((c) => c.userId === p.userId),
                Boolean(current),
              ),
              events,
            };
          }),
        );
        const h = historyFor(history, p.userId!);
        return json(200, {
          userId: p.userId,
          userName: member?.userName ?? history.names.get(p.userId!) ?? "Member",
          joinedAt: member?.joinedAt ?? null,
          note: note?.note ?? "",
          summary: h.summary,
          pattern: h.pattern,
          timeline,
        });
      }

      case "PUT /chapters/{chapterId}/members/{userId}/note": {
        // A Facilitator's private note on a member (e.g. "asked to stop
        // spot-hogging, Oct 9") - never shown to the member.
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        const note = String(body(event).note ?? "").slice(0, 2000);
        await tracking.setMemberNote(p.chapterId!, p.userId!, note, userId);
        await audit.record(userId, "member.note.set", `${p.chapterId}:${p.userId}`);
        return json(204, {});
      }

      case "GET /chapters/{chapterId}/locations": {
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        return json(200, await locations.listLocations(p.chapterId!));
      }

      case "POST /chapters/{chapterId}/locations": {
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        const location = await toHttpError(
          () =>
            locations.createLocation(
              p.chapterId!,
              body(event) as { name: unknown; address: unknown },
            ),
          400,
        );
        await audit.record(userId, "location.create", `${p.chapterId}:${location.name}`);
        return json(201, location);
      }

      case "PUT /chapters/{chapterId}/locations/{locationId}": {
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        const location = await toHttpError(
          () =>
            locations.updateLocation(
              p.chapterId!,
              p.locationId!,
              body(event) as { name: unknown; address: unknown },
            ),
          400,
        );
        await audit.record(userId, "location.update", `${p.chapterId}:${location.name}`);
        return json(200, location);
      }

      case "DELETE /chapters/{chapterId}/locations/{locationId}": {
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        await locations.deleteLocation(p.chapterId!, p.locationId!);
        await audit.record(userId, "location.delete", `${p.chapterId}:${p.locationId}`);
        return json(204, {});
      }

      case "GET /chapters/{chapterId}/meetings/{date}/photo-upload-url": {
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        const contentType = q.contentType === "image/png" ? "image/png" : "image/jpeg";
        const result = await createUploadUrl(
          `chapters/${p.chapterId}/meetings/${p.date}`,
          contentType,
        );
        return json(200, result);
      }

      case "POST /admin/weekly-topic": {
        requireAdmin(claims);
        const b = body(event);
        const weekId = topicWeekId();
        const imageUrl = b.imageUrl as string;
        const text = b.text as string;
        const jumpOffQuestions = (b.jumpOffQuestions as string | undefined) ?? null;
        const allChapters = await chapters.listChapters();
        const announce = (chapterId: string) =>
          chat.postMessage(
            chapterId,
            userId,
            userName,
            myProfilePictureUrl,
            "admin",
            `This week's topic: ${text}`,
          );

        // "Select groups" (AdminWeeklyTopic.tsx): the topic goes only to
        // these groups, as their override for this week - so a different
        // topic can run elsewhere the same week (the global one, or another
        // selected-groups publish).
        if (b.chapterIds !== undefined) {
          if (
            !Array.isArray(b.chapterIds) ||
            b.chapterIds.length === 0 ||
            !b.chapterIds.every((id) => typeof id === "string")
          ) {
            throw new HttpError(400, "chapterIds must be a non-empty list of group ids");
          }
          const chapterIds = [...new Set(b.chapterIds as string[])];
          const known = new Set(allChapters.map((c) => c.id));
          const unknown = chapterIds.filter((id) => !known.has(id));
          if (unknown.length > 0) throw new HttpError(400, `Unknown group: ${unknown.join(", ")}`);
          await Promise.all(
            chapterIds.map(async (chapterId) => {
              await topics.setChapterOverride(
                chapterId,
                weekId,
                imageUrl,
                text,
                userId,
                jumpOffQuestions,
              );
              await announce(chapterId);
              await audit.record(userId, "topic.publish", `${weekId} ${chapterId}`);
            }),
          );
          return json(201, { weekId, imageUrl, text, jumpOffQuestions, chapterIds });
        }

        const topic = await topics.publishGlobalTopic(
          weekId,
          imageUrl,
          text,
          userId,
          jumpOffQuestions,
        );
        // Announce to every chapter that doesn't already have its own topic
        // for this week (a selected-groups publish above) - that takes
        // precedence, so their chat already got its own announcement.
        await Promise.all(
          allChapters.map(async (c) => {
            const override = await topics.getChapterOverride(c.id, weekId);
            if (override) return;
            await announce(c.id);
          }),
        );
        await audit.record(userId, "topic.publish", weekId);
        return json(201, topic);
      }

      case "GET /admin/weekly-topic/photo-upload-url": {
        requireAdmin(claims);
        const contentType = q.contentType === "image/png" ? "image/png" : "image/jpeg";
        return json(200, await createUploadUrl("topics/global", contentType));
      }

      case "GET /chapters/{chapterId}/topic": {
        // No requireMember - same signed-in-or-not preview tier as the
        // meetings list/recurrence rule above. jumpOffQuestions is the one
        // field held back from a fully anonymous caller (infra/lib/
        // constructs/api.ts's publicRoutes) - everything else (text,
        // image) is what the pasted "browse while logged
        // out" spec calls out as visible.
        const topic = await topics.getEffectiveTopic(p.chapterId!, topicWeekId());
        if (!topic) throw new HttpError(404, "No topic published yet this week");
        return json(200, userId ? topic : { ...topic, jumpOffQuestions: null });
      }

      case "GET /topic-catalog": {
        // Admins and Facilitators (a Leader of any chapter) only - a plain
        // Member doesn't browse Topics at all. A meeting's own topic details
        // reach them through GET .../meetings/{date}'s topicDetail instead.
        await requireFacilitatorOrAdmin(claims, userId);
        const [entries, globalTopics] = await Promise.all([
          topicCatalog.listTopics(),
          topics.listGlobalTopics(),
        ]);
        // Each entry's most recent publishedAt among weekly topics whose
        // text matches its name - same by-name match handler.ts already
        // uses to resolve a meeting's own topic against the catalog, since
        // WeeklyTopic only snapshots the text, not a catalog slug.
        const lastFeaturedByName = new Map<string, string>();
        for (const w of globalTopics) {
          const key = w.text.trim().toLowerCase();
          const existing = lastFeaturedByName.get(key);
          if (!existing || w.publishedAt > existing) lastFeaturedByName.set(key, w.publishedAt);
        }
        return json(
          200,
          entries.map((e) => ({
            ...e,
            lastFeaturedAt: lastFeaturedByName.get(e.name.trim().toLowerCase()) ?? null,
          })),
        );
      }

      case "POST /topic-catalog": {
        await requireFacilitatorOrAdmin(claims, userId);
        const b = body(event);
        const entry = await toHttpError(
          () =>
            topicCatalog.createTopic(
              b.name as string,
              (b.imageUrl as string | undefined) ?? null,
              (b.jumpOffQuestions as string | undefined) ?? null,
              (b.jumpOffQuestionsEs as string | undefined) ?? null,
              (b.jumpOffQuestionsFr as string | undefined) ?? null,
            ),
          400,
        );
        await audit.record(userId, "topic-catalog.create", entry.slug);
        return json(201, entry);
      }

      case "PUT /topic-catalog/{slug}": {
        await requireFacilitatorOrAdmin(claims, userId);
        const b = body(event);
        const edits = {
          ...(b.name !== undefined ? { name: b.name as string } : {}),
          ...(b.imageUrl !== undefined ? { imageUrl: b.imageUrl as string | null } : {}),
          ...(b.jumpOffQuestions !== undefined
            ? { jumpOffQuestions: b.jumpOffQuestions as string | null }
            : {}),
          ...(b.jumpOffQuestionsEs !== undefined
            ? { jumpOffQuestionsEs: b.jumpOffQuestionsEs as string | null }
            : {}),
          ...(b.jumpOffQuestionsFr !== undefined
            ? { jumpOffQuestionsFr: b.jumpOffQuestionsFr as string | null }
            : {}),
        };
        const entry = await toHttpError(() => topicCatalog.updateTopic(p.slug!, edits), 404);
        await audit.record(userId, "topic-catalog.update", entry.slug);
        return json(200, entry);
      }

      case "POST /topic-suggestions": {
        await requireFeature("topicSuggestions");
        const b = body(event);
        const suggestion = await topicSuggestions.createSuggestion({
          name: b.name as string,
          jumpOffQuestions: (b.jumpOffQuestions as string | undefined) ?? null,
          suggestedBy: userId,
          suggestedByName: userName,
        });
        await audit.recordActivity(userId, "topic-suggestion.create", suggestion.id);
        return json(201, suggestion);
      }

      case "GET /admin/topic-suggestions": {
        requireAdmin(claims);
        await requireFeature("topicSuggestions");
        return json(200, await topicSuggestions.listSuggestions());
      }

      case "PUT /admin/topic-suggestions/{id}/approve": {
        requireAdmin(claims);
        await requireFeature("topicSuggestions");
        const suggestion = await toHttpError(async () => {
          const found = await topicSuggestions.getSuggestion(p.id!);
          if (!found) throw new HttpError(404, "Suggestion not found");
          if (found.status !== "pending") throw new HttpError(400, "Already decided");
          const entry = await topicCatalog.createTopic(found.name, null, found.jumpOffQuestions);
          return topicSuggestions.decideSuggestion(p.id!, "approved", userId, entry.slug);
        }, 400);
        await audit.record(userId, "topic-suggestion.approve", p.id!);
        return json(200, suggestion);
      }

      case "PUT /admin/topic-suggestions/{id}/reject": {
        requireAdmin(claims);
        await requireFeature("topicSuggestions");
        const suggestion = await toHttpError(
          () => topicSuggestions.decideSuggestion(p.id!, "rejected", userId),
          404,
        );
        await audit.record(userId, "topic-suggestion.reject", p.id!);
        return json(200, suggestion);
      }

      case "GET /topic-catalog/photo-upload-url": {
        await requireFacilitatorOrAdmin(claims, userId);
        const contentType = q.contentType === "image/png" ? "image/png" : "image/jpeg";
        return json(200, await createUploadUrl("topic-catalog", contentType));
      }

      case "GET /admin/analytics": {
        requireAdmin(claims);
        const weeks = parsePositiveInt(q.weeks);
        return json(200, await getAnalyticsSummary(weeks));
      }

      case "GET /admin/meetings": {
        requireAdmin(claims);
        const today = new Date().toISOString().slice(0, 10);
        const defaultFrom = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000)
          .toISOString()
          .slice(0, 10);
        const from = q.from ?? defaultFrom;
        const to = q.to ?? today;
        const stored = await meetings.listMeetingsInRange(from, to);
        // A recurring occurrence only gets an item once someone RSVPs,
        // reports on, or edits it - without these, "Upcoming" showed just
        // the handful of dates that had already happened to materialize.
        // Inactive chapters are skipped, same as nearby.ts. A virtual
        // occurrence has no RSVPs by definition (rsvp() materializes it),
        // so it gets rsvpCount: 0 below instead of a countRsvps query.
        const virtual =
          to >= today
            ? await meetings.listVirtualOccurrencesInRange(
                (await chapters.listChapters())
                  .filter((c) => c.status !== "inactive")
                  .map((c) => c.id),
                from,
                to,
                new Set(stored.map((m) => `${m.chapterId}#${m.date}`)),
              )
            : [];
        // hasMeetingStarted (below) needs each row's chapter timezone,
        // which the denormalized ChapterSummary from listChapters doesn't
        // carry (see its own comment) - fetched once per distinct chapter
        // actually present here, not per meeting, so this stays bounded
        // by chapter count rather than falling into the same O(meetings)
        // trap the rsvpCount comment below already warns about.
        const distinctChapterIds = [...new Set([...stored, ...virtual].map((m) => m.chapterId))];
        const timezoneByChapterId = new Map(
          await Promise.all(
            distinctChapterIds.map(
              async (id) => [id, (await chapters.getChapter(id))?.timezone ?? "UTC"] as const,
            ),
          ),
        );
        const hasStarted = (m: { chapterId: string; date: string; time: string }) =>
          hasMeetingStarted(m.date, m.time, timezoneByChapterId.get(m.chapterId) ?? "UTC");
        // Serves both AdminMeetings.tsx ("Upcoming", where this is the
        // meaningful number - attendanceCount is always null pre-meeting)
        // and AdminPastMeetings.tsx ("Past", where the Attendance column
        // shows attendanceCount once a Leader reports it, falling back to
        // this RSVP count - in red - until then). Skipped entirely once a
        // past meeting has a reported attendanceCount, since it's not
        // displayed at that point: a wide historical range (Past
        // Meetings' own default is 90 days back, but an Admin can pick
        // anything) can cover thousands of meetings, and one countRsvps
        // DynamoDB query per one of those, unconditionally, blew straight
        // through this Lambda's 10s timeout on a real range that swept in
        // the seeded dataset's 1,600+ meetings.
        // A meeting with no topic of its own shows the global weekly
        // topic instead of a bare "—" (AdminMeetingsView.tsx), but only
        // for the current topic week - the only week that can possibly have
        // one published, since the Sunday publish for any later week
        // hasn't happened yet (topics/week.ts). One lookup total, not per
        // meeting or per chapter: with a wide historical range covering
        // 1,600+ meetings (see the rsvpCount comment above), anything
        // per-row risks the same timeout.
        const currentWeekId = topicWeekId();
        // Plus one BatchGet for the groups that got their own topic this
        // week (a selected-groups publish), which wins over the global one.
        const [currentWeekGlobal, currentWeekOverrides] = await Promise.all([
          topics.getGlobalTopic(currentWeekId),
          topics.getChapterOverrides(
            [...stored, ...virtual].map((m) => m.chapterId),
            currentWeekId,
          ),
        ]);
        function weeklyTopicFor(m: {
          chapterId: string;
          date: string;
          topic: string | null;
        }): string | null {
          if (m.topic) return null;
          if (topicWeekId(new Date(`${m.date}T00:00:00Z`)) !== currentWeekId) return null;
          return currentWeekOverrides.get(m.chapterId)?.text ?? currentWeekGlobal?.text ?? null;
        }

        const withRsvpCounts = await Promise.all(
          stored.map(async (m) => ({
            ...m,
            weeklyTopic: weeklyTopicFor(m),
            // AdminMeetingsView.tsx filters by this, not just date - "Past"
            // and "Upcoming" both default to a range that includes today at
            // its boundary, so a same-day meeting that hasn't happened yet
            // (or, rarer, one dated "tomorrow" relative to the viewer but
            // already past Lambda's own UTC "today") needs an actual
            // started/not-started signal, not just where its date falls.
            hasStarted: hasStarted(m),
            rsvpCount:
              !hasStarted(m) || m.attendanceCount === null
                ? await meetings.countRsvps(m.chapterId, m.date)
                : 0,
          })),
        );
        const virtualRows = virtual.map((m) => ({
          ...m,
          attendanceCount: null,
          photoUrl: null,
          topic: null,
          weeklyTopic: weeklyTopicFor({ chapterId: m.chapterId, date: m.date, topic: null }),
          hasStarted: hasStarted(m),
          rsvpCount: 0,
        }));
        return json(
          200,
          [...withRsvpCounts, ...virtualRows].sort((a, b) => b.date.localeCompare(a.date)),
        );
      }

      case "POST /admin/meetings/cancel": {
        // AdminMeetingsView.tsx's upcoming-mode "Cancel Selected" - the
        // same soft cancel + audit + notification as the per-meeting
        // DELETE .../meetings/{date} above, just network-wide and
        // batched. (It used to call /admin/meetings/delete, which hard-
        // deleted the item: no notifications, orphaned RSVPs, and a
        // recurring date simply reappeared as a virtual occurrence.)
        // Per-item failures (already canceled, past, not a meeting) are
        // reported back rather than failing the whole batch.
        requireAdmin(claims);
        const b = body(event);
        const items = (b.items as Array<{ chapterId: string; date: string }> | undefined) ?? [];
        const results = await Promise.allSettled(
          items.map(async ({ chapterId, date }) => {
            const [meetingForCancel, chapterForCancel] = await Promise.all([
              meetings.getMeetingOrVirtual(chapterId, date),
              chapters.getChapter(chapterId),
            ]);
            if (
              meetingForCancel &&
              chapterForCancel &&
              hasMeetingStarted(date, meetingForCancel.time, chapterForCancel.timezone)
            ) {
              throw new Error("Can't cancel a past meeting");
            }
            await cancelAndNotify(chapterId, date, userId);
          }),
        );
        const failed = results.flatMap((r, i) =>
          r.status === "rejected"
            ? [
                {
                  ...items[i],
                  reason: r.reason instanceof Error ? r.reason.message : String(r.reason),
                },
              ]
            : [],
        );
        return json(200, { canceled: items.length - failed.length, failed });
      }

      case "POST /admin/meetings/delete": {
        requireAdmin(claims);
        const b = body(event);
        const items = (b.items as Array<{ chapterId: string; date: string }> | undefined) ?? [];
        const deleted = await meetings.deleteMeetings(items);
        await audit.record(userId, "meetings.bulk-delete", `${deleted} meeting(s)`);
        return json(200, { deleted });
      }

      case "GET /admin/collations/{weekId}": {
        requireAdmin(claims);
        const collation = await getCollation(p.weekId!);
        if (!collation) throw new HttpError(404, "No collation generated for that week");
        return json(200, collation);
      }

      case "POST /admin/collations/generate": {
        // Always the current week - see collation/repo.ts's weekRange.
        // Regenerating an arbitrary past week isn't supported since it'd
        // need an actual date within that ISO week, not just its label.
        requireAdmin(claims);
        const collation = await generateCollation();
        await audit.record(userId, "collation.generate", collation.weekId);
        return json(201, collation);
      }

      case "GET /admin/audit-log": {
        requireAdmin(claims);
        // ?log=activity - the Member activity tab (AdminAuditLog.tsx).
        const page = await audit.list(
          parsePositiveInt(q.limit),
          q.before,
          q.log === "activity" ? "activity" : "audit",
        );
        return json(200, { ...page, entries: await describeAuditEntries(page.entries) });
      }

      // Any signed-in user, not Admin-only - the web app needs this to
      // decide what to render before it knows whether the caller is an
      // Admin viewing AdminFeatureFlags.tsx or a Member who should just
      // never see a disabled feature's UI at all.
      case "GET /me/inbox": {
        // Inbox.tsx and TopNav's unread badge - the caller's conversations
        // with Facilitators and the announcements they've been sent.
        const entries = await inbox.listEntries(userId);
        return json(200, { entries, unreadCount: entries.filter((e) => e.unread).length });
      }

      case "GET /me/inbox/{threadId}": {
        const thread = await inbox.getThread(p.threadId!);
        if (!thread) throw new HttpError(404, "Conversation not found");
        const entry = await inbox.getEntry(userId, thread.id);
        // A Facilitator appointed after a member's conversation began (no
        // entry of their own yet) or any Admin can still open it.
        let canSee = Boolean(entry);
        let isModerator = isAdmin(claims);
        if (!isModerator) {
          const m = await membership.getMembership(thread.chapterId, userId);
          isModerator = m?.role === "leader";
        }
        if (!canSee && thread.kind === "member" && isModerator) canSee = true;
        if (!canSee) throw new HttpError(404, "Conversation not found");
        if (entry?.unread) await inbox.markEntryRead(userId, thread.id);
        return json(200, {
          thread,
          messages: await inbox.listMessages(thread.id),
          // Announcements are one-way; a member's conversation takes
          // replies from the member and the group's Facilitators/Admins.
          canReply: thread.kind === "member" && (thread.memberId === userId || isModerator),
        });
      }

      case "POST /me/inbox/{threadId}/messages": {
        const thread = await inbox.getThread(p.threadId!);
        if (!thread || thread.kind !== "member" || !thread.memberId) {
          throw new HttpError(404, "Conversation not found");
        }
        const isMember = thread.memberId === userId;
        let role: SenderRole = "member";
        if (isAdmin(claims)) role = "admin";
        const m = await membership.getMembership(thread.chapterId, userId);
        if (m?.role === "leader") role = "leader";
        if (!isMember && role === "member") throw new HttpError(404, "Conversation not found");
        if (isMember && !m) throw new HttpError(403, "Join the group first");
        const chapter = await chapters.getChapter(thread.chapterId);
        if (!chapter) throw new HttpError(404, "Group not found");
        const text = await toHttpError(async () => inbox.cleanBody(body(event).body), 400);
        await toHttpError(
          () =>
            inboxSend.sendMemberMessage({
              chapter,
              memberId: thread.memberId!,
              memberName: thread.memberName ?? "Member",
              sender: {
                userId,
                name: userName,
                profilePictureUrl: myProfilePictureUrl,
                role: isMember ? "member" : role,
              },
              body: text,
            }),
          400,
        );
        return json(201, { threadId: thread.id });
      }

      case "POST /chapters/{chapterId}/facilitator-messages": {
        // A Member's feedback/question to their group's Facilitators -
        // continues their one conversation with them if it exists.
        const m = await membership.getMembership(p.chapterId!, userId);
        if (!m) throw new HttpError(403, "Join the group first");
        const chapter = await chapters.getChapter(p.chapterId!);
        if (!chapter) throw new HttpError(404, "Group not found");
        const b = body(event);
        const text = await toHttpError(async () => inbox.cleanBody(b.body), 400);
        const subject =
          typeof b.subject === "string" ? b.subject.trim().slice(0, inbox.MAX_SUBJECT_LENGTH) : "";
        const thread = await toHttpError(
          () =>
            inboxSend.sendMemberMessage({
              chapter,
              memberId: userId,
              memberName: userName,
              sender: {
                userId,
                name: userName,
                profilePictureUrl: myProfilePictureUrl,
                role: "member",
              },
              body: text,
              subject,
            }),
          400,
        );
        return json(201, { threadId: thread.id });
      }

      case "POST /chapters/{chapterId}/announcements": {
        // ContactMembers.tsx - a Facilitator's (or Admin's) message to
        // some or all of the group. { preview: true } only counts who it
        // would reach.
        await requireLeaderOrAdmin(claims, p.chapterId!, userId);
        const chapter = await chapters.getChapter(p.chapterId!);
        if (!chapter) throw new HttpError(404, "Group not found");
        const b = body(event);
        const audience = await toHttpError(async () => inboxSend.parseAudience(b.audience), 400);
        const recipients = await inboxSend.resolveAudience(chapter.id, audience, userId);
        if (b.preview === true) return json(200, { count: recipients.length });
        const subject = await toHttpError(async () => inbox.cleanSubject(b.subject), 400);
        const text = await toHttpError(async () => inbox.cleanBody(b.body), 400);
        const m = await membership.getMembership(chapter.id, userId);
        const thread = await toHttpError(
          () =>
            inboxSend.sendAnnouncement({
              chapter,
              sender: {
                userId,
                name: userName,
                profilePictureUrl: myProfilePictureUrl,
                role: m?.role === "leader" ? "leader" : "admin",
              },
              subject,
              body: text,
              recipients,
            }),
          400,
        );
        await audit.record(
          userId,
          "announcement.send",
          `${chapter.id}:${recipients.length} recipient(s)`,
        );
        return json(201, { threadId: thread.id, count: recipients.length });
      }

      case "GET /stats/last-week": {
        // Public - the intro screens' "N philosophers met last week across
        // M countries" (web IntroOnboarding.tsx), shown before sign-in.
        return json(200, await getLastWeekReach());
      }

      case "GET /feature-flags": {
        return json(200, await flags.getFlags());
      }

      case "PUT /admin/feature-flags": {
        requireAdmin(claims);
        const b = body(event);
        const key = b.key as string;
        if (!FEATURE_FLAG_KEYS.includes(key as FeatureFlagKey)) {
          throw new HttpError(400, `Unknown feature flag: ${key}`);
        }
        const result = await flags.setFlag(key as FeatureFlagKey, Boolean(b.enabled));
        await audit.record(userId, `feature-flag.${b.enabled ? "enable" : "disable"}`, key);
        return json(200, result);
      }

      case "GET /geocode": {
        requireAdmin(claims);
        const city = q.city;
        const country = q.country;
        if (!city || !country) throw new HttpError(400, "city and country are required");
        const result = await geocodeCity(city, country);
        if (!result) throw new HttpError(404, "No match found for that city/country");
        return json(200, result);
      }

      case "GET /admin/users": {
        requireAdmin(claims);
        const email = q.email;
        if (!email) return json(200, await users.listAllUsers());
        if (email.includes('"')) throw new HttpError(400, "Invalid email");
        const found = await users.findUserByEmail(email);
        if (!found) throw new HttpError(404, "No user with that email");
        return json(200, found);
      }

      case "GET /admin/users/{sub}": {
        // Everything an Admin sees when opening a member (ChapterMembersPanel
        // .tsx's member card, AdminUsers.tsx's row): the account summary
        // (full name, email, phone, Admin), every group with their role, and
        // the meetings they're down for - upcoming and past - across all of
        // them. "Down for" = getRsvp, so a Facilitator's own groups' meetings
        // count (meetings/repo.ts). Past is each group's recent history
        // (listPastMeetings' default window), most recent first.
        requireAdmin(claims);
        const sub = p.sub!;
        const summary = await users.getUserSummary(sub);
        if (!summary) throw new HttpError(404, "No account found for this member");
        const memberships = await membership.listMemberships(sub);
        const perChapter = await Promise.all(
          memberships.map(async (m) => {
            const chapter = await chapters.getChapter(m.chapterId);
            if (!chapter) return null;
            const [upcoming, past] = await Promise.all([
              meetings.listUpcomingMeetings(m.chapterId, chapter.timezone),
              meetings.listPastMeetings(m.chapterId, chapter.timezone),
            ]);
            const base = {
              chapterId: chapter.id,
              chapterName: chapter.name,
              country: chapter.country,
            };
            const attending = async <T extends { date: string }>(list: T[]) =>
              (
                await Promise.all(
                  list.map(async (mt) => ({
                    mt,
                    rsvp: await meetings.getRsvp(chapter.id, mt.date, sub),
                  })),
                )
              ).filter((x) => x.rsvp);
            return {
              group: { ...base, city: chapter.city, role: m.role, joinedAt: m.joinedAt },
              upcoming: (await attending(upcoming)).map(({ mt, rsvp }) => ({
                ...base,
                date: mt.date,
                time: mt.time,
                address: mt.address,
                facilitating: Boolean(rsvp?.facilitator),
              })),
              past: (await attending(past)).map(({ mt }) => ({
                ...base,
                date: mt.date,
                time: mt.time,
                attendanceCount: mt.attendanceCount,
              })),
            };
          }),
        );
        const found = perChapter.filter((x): x is NonNullable<typeof x> => x !== null);
        return json(200, {
          user: summary,
          groups: found
            .map((x) => x.group)
            .sort((a, b) => a.chapterName.localeCompare(b.chapterName)),
          upcoming: found
            .flatMap((x) => x.upcoming)
            .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)),
          past: found.flatMap((x) => x.past).sort((a, b) => b.date.localeCompare(a.date)),
        });
      }

      case "PUT /admin/users/{sub}/admin": {
        requireAdmin(claims);
        await users.setAdminStatus(p.sub!, true);
        await audit.record(userId, "admin.grant", p.sub!);
        await notifications.createNotification({
          userId: p.sub!,
          type: "role_elevated",
          title: "You're now an Admin",
        });
        return json(200, {});
      }

      case "DELETE /admin/users/{sub}/admin": {
        requireAdmin(claims);
        // A real, easy-to-hit lockout otherwise: the only path back from
        // "no Admins left" is a manual Cognito console/CLI fix (see
        // CLAUDE.md - the first Admin is seeded outside the app for the
        // same reason there's no in-app path to create one from scratch).
        if (p.sub === userId) throw new HttpError(400, "You can't remove your own Admin access");
        await users.setAdminStatus(p.sub!, false);
        await audit.record(userId, "admin.revoke", p.sub!);
        return json(200, {});
      }

      case "GET /me/data-export": {
        // Profile.tsx's "Download my data" - a GDPR subject access request
        // answered on the spot (privacy/personal-data.ts).
        const exported = await personalData.exportPersonalData(userId);
        await audit.recordActivity(userId, "user.data-export", "self");
        return json(200, exported);
      }

      case "DELETE /me/account": {
        // Profile.tsx's "Delete my account" - erasure on request. The
        // audit entry can't name them (that's the point), so it records
        // only that it happened.
        const summary = await personalData.deletePersonalData(userId);
        await audit.record(personalData.DELETED_USER, "user.self-delete", "account");
        return json(200, summary);
      }

      case "GET /admin/users/{sub}/data-export": {
        // The same export for a request that arrives by email - an Admin
        // pulls it from the member's page (AdminMemberDetails.tsx).
        requireAdmin(claims);
        const exported = await personalData.exportPersonalData(p.sub!);
        await audit.record(userId, "user.data-export", p.sub!);
        return json(200, exported);
      }

      case "DELETE /admin/users/{sub}": {
        // Erasure requested by email. An Admin removes themselves from
        // their own Profile, not here - so an Admin can't lock themselves
        // out by mis-click on the wrong row.
        requireAdmin(claims);
        if (p.sub === userId) {
          throw new HttpError(400, "Delete your own account from your Profile instead");
        }
        const summary = await personalData.deletePersonalData(p.sub!);
        await audit.record(userId, "user.delete", personalData.DELETED_USER);
        return json(200, summary);
      }

      case "PUT /admin/users/{sub}/test-new-user": {
        requireAdmin(claims);
        const b = body(event);
        const value = Boolean(b.value);
        // Turning it on is the reset itself (see resetToNewUser) - every
        // time, not just on a false->true transition, so an Admin can
        // re-run the same test from scratch after the account rejoined
        // things during a previous pass. Turning it off only clears the
        // marker; there's nothing to undo (see UserProfile.testNewUser).
        if (value) await resetToNewUser(p.sub!);
        await profile.setTestNewUser(p.sub!, value);
        await audit.record(
          userId,
          value ? "user.test-new-user.set" : "user.test-new-user.clear",
          p.sub!,
        );
        return json(200, {});
      }

      default:
        return json(404, { error: "Not found" });
    }
  } catch (err) {
    if (err instanceof HttpError) return json(err.statusCode, { error: err.message });
    console.error(err);
    return json(500, { error: "Internal error" });
  }
}
