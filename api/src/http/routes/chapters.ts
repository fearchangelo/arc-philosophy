// Groups ('chapters' in code): the directory, a group's details, membership, roster, roles, moderation, reports and saved venues.

import * as chapters from "../../chapters/repo.js";
import * as membership from "../../chapters/membership-repo.js";
import * as locations from "../../locations/repo.js";
import * as audit from "../../admin/audit-repo.js";
import * as users from "../../admin/users-repo.js";
import * as attendance from "../../meetings/attendance.js";
import * as profile from "../../profile/repo.js";
import * as devices from "../../push/devices-repo.js";
import { isAdmin } from "../../lib/authz.js";
import { createUploadUrl } from "../../media/presign.js";
import * as reports from "../../reports/repo.js";
import * as notifications from "../../notifications/repo.js";
import { publishChapterOgSnapshot } from "../../chapters/og-snapshot.js";
import { publishMeetingOgSnapshots } from "../../meetings/og-snapshot.js";
import { HttpError, json } from "../respond.js";
import {
  requireAdmin,
  requireFeature,
  requireLeaderOrAdmin,
  requireMember,
  toHttpError,
  type RouteTable,
  parseBody,
} from "./common.js";
import { z } from "zod";
import { httpUrl, latitude, longitude, nonEmpty, text, timeZone } from "./validate.js";
import { hideChapterLocation } from "../../meetings/hide-location.js";

// "Alex Example" -> "Alex E." - mirrors web/src/lib/initials.ts's
// firstNameLastInitial (chat's privacy rule), applied server-side where a
// name goes to people who shouldn't see full last names.
export function firstNameLastInitial(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return name.trim();
  return `${parts[0]} ${parts[parts.length - 1].charAt(0).toUpperCase()}.`;
}

const newChapterSchema = z.object({
  name: nonEmpty.max(200),
  city: nonEmpty.max(200),
  country: nonEmpty.max(100),
  language: nonEmpty.max(20),
  timezone: timeZone,
  logoUrl: httpUrl.nullish(),
  groupPhotoUrl: httpUrl.nullish(),
  lat: latitude,
  lng: longitude,
});

// Every field optional: PUT sends only what changed (EditChapter.tsx).
const chapterEditsSchema = z.object({
  name: nonEmpty.max(200).optional(),
  city: nonEmpty.max(200).optional(),
  country: nonEmpty.max(100).optional(),
  language: nonEmpty.max(20).optional(),
  timezone: timeZone.optional(),
  logoUrl: httpUrl.nullable().optional(),
  groupPhotoUrl: httpUrl.nullable().optional(),
  defaultMeetingAddress: text(500).nullable().optional(),
  meetingInstructions: text(2000).nullable().optional(),
  description: text(30_000).nullable().optional(),
  stateProvince: text(100).nullable().optional(),
  donationUrl: httpUrl.nullable().optional(),
  lat: latitude.optional(),
  lng: longitude.optional(),
});

const locationSchema = z.object({ name: nonEmpty.max(200), address: nonEmpty.max(500) });

export const routes: RouteTable = {
  "GET /chapters": async ({ q }) => {
    const near = q.lat && q.lng ? { lat: Number(q.lat), lng: Number(q.lng) } : undefined;
    return json(200, await chapters.listChapters(near));
  },

  "GET /chapters/photo-upload-url": async ({ claims, q }) => {
    // For NewChapter.tsx, where there's no chapter id yet to scope the
    // upload key to - "new" is a fixed placeholder prefix (not this
    // upload's eventual chapter's id, which doesn't exist until the
    // form actually submits).
    requireAdmin(claims);
    const contentType = q.contentType === "image/png" ? "image/png" : "image/jpeg";
    return json(200, await createUploadUrl("chapters/new", contentType));
  },

  "POST /chapters": async ({ event, claims, userId }) => {
    requireAdmin(claims);
    const b = parseBody(event, newChapterSchema);
    const chapter = await chapters.createChapter({
      ...b,
      logoUrl: b.logoUrl ?? null,
      groupPhotoUrl: b.groupPhotoUrl ?? null,
    });
    await audit.record(userId, "chapter.create", chapter.id);
    await publishChapterOgSnapshot(chapter);
    return json(201, chapter);
  },

  "GET /chapters/{chapterId}": async ({ userId, p }) => {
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
    const detail = {
      ...chapter,
      defaultMeetingLocationName: chapter.defaultMeetingAddress
        ? locations.venueNameFor(venues, chapter.defaultMeetingAddress)
        : null,
    };
    // Where the group meets is for signed-in users only.
    return json(200, userId ? detail : hideChapterLocation(detail));
  },

  "PUT /chapters/{chapterId}": async ({ event, claims, userId, p }) => {
    // Leaders ("Facilitators" in the UI) edit their own group's details
    // too - name, location, description, meeting address, images.
    // Active/inactive status stays Admin-only (its own endpoint below).
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    const b = parseBody(event, chapterEditsSchema);
    // Only what was sent - a field left out keeps its current value.
    const edits: chapters.ChapterEdits = Object.fromEntries(
      Object.entries(b).filter(([, value]) => value !== undefined),
    );

    const chapter = await toHttpError(() => chapters.updateChapter(p.chapterId!, edits), 404);
    await audit.record(userId, "chapter.update", chapter.id);
    await publishChapterOgSnapshot(chapter);
    // The group's name/photo also appear in its meetings' link previews.
    await publishMeetingOgSnapshots(chapter);
    return json(200, chapter);
  },

  "GET /chapters/{chapterId}/photo-upload-url": async ({ claims, userId, p, q }) => {
    // Same tier as PUT /chapters/{chapterId} above - the logo/group
    // photo upload is part of editing the group's details.
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    const contentType = q.contentType === "image/png" ? "image/png" : "image/jpeg";
    return json(200, await createUploadUrl(`chapters/${p.chapterId}`, contentType));
  },

  "GET /chapters/{chapterId}/membership": async ({ userId, p }) => {
    // Read-only status check - does NOT create a membership. Lets the
    // web app show a "Join this chapter" prompt for a non-member
    // instead of ChapterChat.tsx's old behavior of silently joining
    // anyone who merely opened the page (a real reported bug: an
    // Admin who'd only ever clicked into a chapter to look around
    // turned up as a member of it).
    const m = await membership.getMembership(p.chapterId!, userId);
    if (!m) throw new HttpError(404, "Not a member of this chapter");
    return json(200, m);
  },

  "POST /chapters/{chapterId}/membership": async ({ userId, userName, myProfilePictureUrl, p }) => {
    const joined = await membership.joinChapter(
      p.chapterId!,
      userId,
      userName,
      myProfilePictureUrl,
    );
    await audit.recordActivity(userId, "chapter.join", p.chapterId!);
    return json(200, joined);
  },

  "DELETE /chapters/{chapterId}/membership": async ({ userId, p }) => {
    await membership.leaveChapter(p.chapterId!, userId);
    await audit.recordActivity(userId, "chapter.leave", p.chapterId!);
    return json(204, {});
  },

  "GET /chapters/{chapterId}/facilitators": async ({ p }) => {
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
  },

  "GET /chapters/{chapterId}/members": async ({ claims, userId, p }) => {
    // Same tier as the RSVP list (requireLeaderOrAdmin, not
    // requireMember) - a member roster is oversight information, not
    // ordinary chapter content every Member should see.
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    return json(200, await membership.listMembers(p.chapterId!));
  },

  "PUT /chapters/{chapterId}/leaders/{userId}": async ({ claims, userId, p }) => {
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
  },

  "DELETE /chapters/{chapterId}/leaders/{userId}": async ({ claims, userId, p }) => {
    requireAdmin(claims);
    const result = await toHttpError(
      () => membership.setRole(p.chapterId!, p.userId!, "member"),
      404,
    );
    await audit.record(userId, "leader.remove", `${p.chapterId}:${p.userId}`);
    return json(200, result);
  },

  "PUT /chapters/{chapterId}/mode": async ({ event, claims, userId, p }) => {
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    const { mode } = parseBody(event, z.object({ mode: z.enum(["open", "announcement-only"]) }));
    await chapters.setChapterMode(p.chapterId!, mode);
    await audit.record(userId, "chapter.mode.set", `${p.chapterId}:${mode}`);
    return json(204, {});
  },

  "PUT /chapters/{chapterId}/status": async ({ event, claims, userId, p }) => {
    // Admin-only, unlike mode above: whether a chapter is a going
    // concern at all is a network-level call (SPEC.md "Admins: create
    // and edit chapters"), not a per-chapter Leader's to make.
    requireAdmin(claims);
    const { status } = parseBody(event, z.object({ status: z.enum(["active", "inactive"]) }));
    await chapters.setChapterStatus(p.chapterId!, status);
    await audit.record(userId, "chapter.status.set", `${p.chapterId}:${status}`);
    return json(204, {});
  },

  "PUT /chapters/{chapterId}/members/{userId}/mute": async ({ event, claims, userId, p }) => {
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    const { muted } = parseBody(event, z.object({ muted: z.boolean() }));
    await toHttpError(() => membership.setMutedByLeader(p.chapterId!, p.userId!, muted), 404);
    await audit.record(
      userId,
      muted ? "member.mute" : "member.unmute",
      `${p.chapterId}:${p.userId}`,
    );
    return json(204, {});
  },

  "POST /chapters/{chapterId}/members/{userId}/ban": async ({ event, claims, userId, p }) => {
    // "Suspend member" (MemberProfileModal.tsx): out of this group for
    // good, and the whole account suspended - from here on it can only
    // sign in, edit its profile and export or delete its data
    // (handler.ts's SUSPENDED_ALLOWED).
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    const { reason } = parseBody(event, z.object({ reason: text(1000).nullish() }));
    if (p.userId === userId) throw new HttpError(400, "You can't suspend yourself");
    const target = await membership.getMembership(p.chapterId!, p.userId!);
    // A Facilitator moderates Members, not their co-Facilitators - that
    // one is an Admin's call. Nobody suspends an Admin: remove the Admin
    // role first.
    if (target?.role === "leader" && !isAdmin(claims)) {
      throw new HttpError(403, "Only an Admin can suspend a Facilitator");
    }
    if ((await users.getUserSummary(p.userId!))?.isAdmin) {
      throw new HttpError(403, "An Admin can't be suspended");
    }
    // Off every upcoming meeting in every group they're in, so no spot
    // stays held by someone who can no longer open the app. Their other
    // memberships are left alone: lifting the suspension gives them back.
    const joined = (await membership.listMemberships(p.userId!)).map((m) => m.chapterId);
    for (const chapterId of new Set([p.chapterId!, ...joined])) {
      const chapter = await chapters.getChapter(chapterId);
      if (!chapter) continue;
      await attendance.removeFromUpcomingMeetings(chapterId, p.userId!, userId, chapter.timezone);
    }
    await membership.banMember(
      p.chapterId!,
      p.userId!,
      target?.userName ?? "Member",
      userId,
      reason || null,
    );
    await profile.suspend(p.userId!, { by: userId, chapterId: p.chapterId! });
    // No more push to their phones; the app re-registers a phone once
    // the suspension is lifted.
    for (const device of await devices.listDevices(p.userId!)) {
      await devices.removeDevice(p.userId!, device.token);
    }
    await audit.record(userId, "member.ban", `${p.chapterId}:${p.userId}`);
    return json(204, {});
  },

  "DELETE /chapters/{chapterId}/members/{userId}/ban": async ({ claims, userId, p }) => {
    // Lifting it stays Admin-only, not Leader/Admin - a Leader who
    // suspended someone in the heat of the moment shouldn't be able to
    // quietly undo it with no oversight; only suspending is Leader-level.
    // The account works again everywhere, and they may rejoin this group.
    requireAdmin(claims);
    await membership.unbanMember(p.chapterId!, p.userId!);
    await profile.liftSuspension(p.userId!);
    await audit.record(userId, "member.unban", `${p.chapterId}:${p.userId}`);
    return json(204, {});
  },

  "GET /chapters/{chapterId}/banned": async ({ claims, userId, p }) => {
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    return json(200, await membership.listBanned(p.chapterId!));
  },

  "POST /chapters/{chapterId}/reports": async ({ event, claims, userId, userName, p }) => {
    await requireMember(claims, p.chapterId!, userId);
    await requireFeature("reporting");
    const { reportedUserId, reason } = parseBody(
      event,
      z.object({ reportedUserId: nonEmpty, reason: nonEmpty.max(2000) }),
    );
    const target = await membership.getMembership(p.chapterId!, reportedUserId);
    const report = await reports.createReport({
      chapterId: p.chapterId!,
      reportedUserId,
      reportedUserName: target?.userName ?? "Member",
      reportedBy: userId,
      reportedByName: userName,
      reason,
    });
    await audit.recordActivity(userId, "report.create", `${p.chapterId}:${reportedUserId}`);
    return json(201, report);
  },

  "GET /chapters/{chapterId}/reports": async ({ claims, userId, p }) => {
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    await requireFeature("reporting");
    return json(200, await reports.listReports(p.chapterId!));
  },

  "PUT /chapters/{chapterId}/reports/{id}/resolve": async ({ claims, userId, p }) => {
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    await requireFeature("reporting");
    const report = await toHttpError(() => reports.resolveReport(p.chapterId!, p.id!, userId), 404);
    await audit.record(userId, "report.resolve", `${p.chapterId}:${p.id}`);
    return json(200, report);
  },

  "PUT /chapters/{chapterId}/self-mute": async ({ event, userId, p }) => {
    const m = await membership.getMembership(p.chapterId!, userId);
    if (!m) throw new HttpError(404, "Join the chapter first");
    const { selfMuted } = parseBody(event, z.object({ selfMuted: z.boolean() }));
    await membership.setSelfMuted(p.chapterId!, userId, selfMuted);
    await audit.recordActivity(
      userId,
      selfMuted ? "chat.self-mute" : "chat.self-unmute",
      p.chapterId!,
    );
    return json(204, {});
  },

  "GET /chapters/{chapterId}/locations": async ({ claims, userId, p }) => {
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    return json(200, await locations.listLocations(p.chapterId!));
  },

  "POST /chapters/{chapterId}/locations": async ({ event, claims, userId, p }) => {
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    const location = await toHttpError(
      () => locations.createLocation(p.chapterId!, parseBody(event, locationSchema)),
      400,
    );
    await audit.record(userId, "location.create", `${p.chapterId}:${location.name}`);
    return json(201, location);
  },

  "PUT /chapters/{chapterId}/locations/{locationId}": async ({ event, claims, userId, p }) => {
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    const location = await toHttpError(
      () => locations.updateLocation(p.chapterId!, p.locationId!, parseBody(event, locationSchema)),
      400,
    );
    await audit.record(userId, "location.update", `${p.chapterId}:${location.name}`);
    return json(200, location);
  },

  "DELETE /chapters/{chapterId}/locations/{locationId}": async ({ claims, userId, p }) => {
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    await locations.deleteLocation(p.chapterId!, p.locationId!);
    await audit.record(userId, "location.delete", `${p.chapterId}:${p.locationId}`);
    return json(204, {});
  },
};
