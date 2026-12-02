// The caller's own account: profile, memberships, notifications, devices, pending reports/reviews, data export and deletion.

import { displayNameOf, phoneOf, pictureOf } from "../../lib/authz.js";
import * as chapters from "../../chapters/repo.js";
import * as membership from "../../chapters/membership-repo.js";
import * as meetings from "../../meetings/repo.js";
import * as personalData from "../../privacy/personal-data.js";
import * as profile from "../../profile/repo.js";
import * as audit from "../../admin/audit-repo.js";
import { getLastWeekReach } from "../../admin/analytics-repo.js";
import { createUploadUrl } from "../../media/presign.js";
import * as notifications from "../../notifications/repo.js";
import * as devices from "../../push/devices-repo.js";
import { json } from "../respond.js";
import { OG_LANGUAGES, type OgLanguage } from "../../i18n/og.js";
import { parseBody, toHttpError, type RouteTable } from "./common.js";
import { dateRange, reviewDismissedFor, reviewFor, rsvpFor } from "../../meetings/siblings.js";
import { z } from "zod";
import { httpUrl, text } from "./validate.js";

// How far back GET /me/pending-reviews looks - same two-week window as
// meetings.listPendingReports' Leader-side reminder.
export const PENDING_REVIEW_DAYS = 14;

const profileSchema = z.object({
  firstName: text(100).optional(),
  lastName: text(100).optional(),
  // "" clears a self-reported email.
  email: z.union([z.email(), z.literal("")]).optional(),
  profilePictureUrl: httpUrl.optional(),
  language: z
    .custom<OgLanguage>(
      (value) => typeof value === "string" && OG_LANGUAGES.includes(value as OgLanguage),
      `must be one of ${OG_LANGUAGES.join(", ")}`,
    )
    .optional(),
});

export const routes: RouteTable = {
  "GET /me/leaderships": async ({ userId }) => {
    const list = await membership.listLeaderships(userId);
    return json(
      200,
      list.map((m) => m.chapterId),
    );
  },

  "POST /me/devices": async ({ event, userId }) => {
    // The mobile app (mobile/, web/src/lib/native.ts) registers this
    // phone's push token after sign-in - push/send.ts delivers every
    // notification to it from then on.
    const { platform, token } = parseBody(
      event,
      z.object({ platform: z.enum(["ios", "android"]), token: z.string().trim().min(1).max(4096) }),
    );
    await devices.registerDevice(userId, platform, token);
    return json(204, {});
  },

  "DELETE /me/devices": async ({ event, userId }) => {
    // Signing out of the app - this phone stops getting this user's
    // notifications.
    const { token } = parseBody(event, z.object({ token: z.string().trim().min(1).max(4096) }));
    await devices.removeDevice(userId, token);
    return json(204, {});
  },

  "GET /me/pending-reports": async ({ userId }) => {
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
  },

  "GET /me/pending-reviews": async ({ userId }) => {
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
          if (past.length === 0) return [];
          // The caller's RSVPs, reviews and dismissals for the whole
          // window in one Query (meetings/siblings.ts), not three reads
          // per meeting. No Facilitator fold-in needed: led groups were
          // skipped above, so a stored RSVP is the only kind there is.
          const { from, to } = dateRange(past.map((m) => m.date));
          const siblings = await meetings.listMeetingSiblingsInRange(chapterId, from, to);
          return past
            .filter(
              (m) =>
                rsvpFor(siblings, [], chapterId, m.date, userId) &&
                !reviewFor(siblings, m.date, userId) &&
                !reviewDismissedFor(siblings, m.date, userId),
            )
            .map((m) => ({
              chapterId,
              chapterName: chapter.name,
              country: chapter.country,
              date: m.date,
              time: m.time,
              photoUrl: m.photoUrl ?? null,
              // For the "glad you enjoyed it" donation prompt shown
              // once the review is in (PendingReviewModal.tsx).
              donationUrl: chapter.donationUrl ?? null,
            }));
        }),
    );
    return json(
      200,
      perChapter.flat().sort((a, b) => b.date.localeCompare(a.date)),
    );
  },

  "GET /me/notifications": async ({ userId }) => {
    return json(200, await notifications.listNotifications(userId));
  },

  "PUT /me/notifications/{id}/read": async ({ userId, p }) => {
    await toHttpError(() => notifications.markRead(userId, p.id!), 404);
    return json(204, {});
  },

  "DELETE /me/notifications/{id}": async ({ userId, p }) => {
    await notifications.deleteNotification(userId, p.id!);
    return json(204, {});
  },

  "GET /me/memberships": async ({ userId }) => {
    const list = await membership.listMemberships(userId);
    return json(
      200,
      list.map((m) => m.chapterId),
    );
  },

  "GET /me/profile": async ({ claims, userId }) => {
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
      // Suspended by a Facilitator/Admin - the web app shows its
      // suspended screen and nothing else (web/src/lib/suspension.ts).
      suspended: Boolean(saved?.suspendedAt),
    });
  },

  "POST /me/onboarding-complete": async ({ userId }) => {
    await profile.markOnboardingCompleted(userId);
    return json(204, {});
  },

  "POST /me/intro-seen": async ({ userId }) => {
    await profile.markIntroSeen(userId);
    return json(204, {});
  },

  "PUT /me/profile": async ({ event, userId }) => {
    const { firstName, lastName, email, profilePictureUrl, language } = parseBody(
      event,
      profileSchema,
    );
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
  },

  "GET /me/profile/photo-upload-url": async ({ userId, q }) => {
    const contentType = q.contentType === "image/png" ? "image/png" : "image/jpeg";
    return json(200, await createUploadUrl(`profiles/${userId}`, contentType));
  },

  "GET /stats/last-week": async () => {
    // Public - the intro screens' "N philosophers met last week across
    // M countries" (web IntroOnboarding.tsx), shown before sign-in.
    return json(200, await getLastWeekReach());
  },

  "GET /me/data-export": async ({ userId }) => {
    // Profile.tsx's "Download my data" - a GDPR subject access request
    // answered on the spot (privacy/personal-data.ts).
    const exported = await personalData.exportPersonalData(userId);
    await audit.recordActivity(userId, "user.data-export", "self");
    return json(200, exported);
  },

  "DELETE /me/account": async ({ userId }) => {
    // Profile.tsx's "Delete my account" - erasure on request. The
    // audit entry can't name them (that's the point), so it records
    // only that it happened.
    const summary = await personalData.deletePersonalData(userId);
    await audit.record(personalData.DELETED_USER, "user.self-delete", "account");
    return json(200, summary);
  },
};
