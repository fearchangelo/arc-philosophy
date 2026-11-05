// Admin-only network oversight: meetings, users, analytics, collations, the audit log, feature flags and geocoding.

import { hasMeetingStarted } from "../../lib/timezone.js";
import * as chapters from "../../chapters/repo.js";
import * as membership from "../../chapters/membership-repo.js";
import * as meetings from "../../meetings/repo.js";
import * as personalData from "../../privacy/personal-data.js";
import * as profile from "../../profile/repo.js";
import * as audit from "../../admin/audit-repo.js";
import { describeAuditEntries } from "../../admin/audit-describe.js";
import * as users from "../../admin/users-repo.js";
import * as topics from "../../topics/repo.js";
import { topicWeekId } from "../../topics/week.js";
import { getAnalyticsSummary } from "../../admin/analytics-repo.js";
import { generateCollation, getCollation } from "../../collation/repo.js";
import { geocodeCity } from "../../geocode/geocode.js";
import * as flags from "../../flags/repo.js";
import * as notifications from "../../notifications/repo.js";
import { HttpError, json } from "../respond.js";
import { FEATURE_FLAG_KEYS } from "../../types.js";
import {
  cancelAndNotify,
  parsePositiveInt,
  requireAdmin,
  type RouteTable,
  parseBody,
} from "./common.js";
import { z } from "zod";
import { isoDate, nonEmpty } from "./validate.js";

// PUT /admin/users/{sub}/test-new-user's actual reset - real deletes, not
// a display-only filter (see UserProfile.testNewUser's comment for why).
// Only ever cancels a chapter's *upcoming* RSVPs before leaving it - past
// ones are history, same as every other "don't rewrite the past" rule
// this app already follows for meeting/attendance records.
export async function resetToNewUser(subjectUserId: string): Promise<void> {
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

const meetingBatchSchema = z.object({
  items: z
    .array(z.object({ chapterId: nonEmpty, date: isoDate }))
    .max(500)
    .default([]),
});

export const routes: RouteTable = {
  "GET /admin/analytics": async ({ claims, q }) => {
    requireAdmin(claims);
    const weeks = parsePositiveInt(q.weeks);
    return json(200, await getAnalyticsSummary(weeks));
  },

  "GET /admin/meetings": async ({ claims, q }) => {
    requireAdmin(claims);
    const today = new Date().toISOString().slice(0, 10);
    const defaultFrom = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const from = q.from ?? defaultFrom;
    const to = q.to ?? today;
    if (!isoDate.safeParse(from).success || !isoDate.safeParse(to).success) {
      throw new HttpError(400, "from and to must be YYYY-MM-DD");
    }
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
            (await chapters.listChapters()).filter((c) => c.status !== "inactive").map((c) => c.id),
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
  },

  "POST /admin/meetings/cancel": async ({ event, claims, userId }) => {
    // AdminMeetingsView.tsx's upcoming-mode "Cancel Selected" - the
    // same soft cancel + audit + notification as the per-meeting
    // DELETE .../meetings/{date} above, just network-wide and
    // batched. (It used to call /admin/meetings/delete, which hard-
    // deleted the item: no notifications, orphaned RSVPs, and a
    // recurring date simply reappeared as a virtual occurrence.)
    // Per-item failures (already canceled, past, not a meeting) are
    // reported back rather than failing the whole batch.
    requireAdmin(claims);
    const { items } = parseBody(event, meetingBatchSchema);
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
  },

  "POST /admin/meetings/delete": async ({ event, claims, userId }) => {
    requireAdmin(claims);
    const { items } = parseBody(event, meetingBatchSchema);
    const deleted = await meetings.deleteMeetings(items);
    await audit.record(userId, "meetings.bulk-delete", `${deleted} meeting(s)`);
    return json(200, { deleted });
  },

  "GET /admin/collations/{weekId}": async ({ claims, p }) => {
    requireAdmin(claims);
    const collation = await getCollation(p.weekId!);
    if (!collation) throw new HttpError(404, "No collation generated for that week");
    return json(200, collation);
  },

  "POST /admin/collations/generate": async ({ claims, userId }) => {
    // Always the current week - see collation/repo.ts's weekRange.
    // Regenerating an arbitrary past week isn't supported since it'd
    // need an actual date within that ISO week, not just its label.
    requireAdmin(claims);
    const collation = await generateCollation();
    await audit.record(userId, "collation.generate", collation.weekId);
    return json(201, collation);
  },

  "GET /admin/audit-log": async ({ claims, q }) => {
    requireAdmin(claims);
    // ?log=activity - the Member activity tab (AdminAuditLog.tsx).
    const page = await audit.list(
      parsePositiveInt(q.limit),
      q.before,
      q.log === "activity" ? "activity" : "audit",
    );
    return json(200, { ...page, entries: await describeAuditEntries(page.entries) });
  },

  "GET /feature-flags": async () => {
    return json(200, await flags.getFlags());
  },

  "PUT /admin/feature-flags": async ({ event, claims, userId }) => {
    requireAdmin(claims);
    const { key, enabled } = parseBody(
      event,
      z.object({ key: z.enum(FEATURE_FLAG_KEYS), enabled: z.boolean() }),
    );
    const result = await flags.setFlag(key, enabled);
    await audit.record(userId, `feature-flag.${enabled ? "enable" : "disable"}`, key);
    return json(200, result);
  },

  "GET /geocode": async ({ claims, q }) => {
    requireAdmin(claims);
    const city = q.city;
    const country = q.country;
    if (!city || !country) throw new HttpError(400, "city and country are required");
    const result = await geocodeCity(city, country);
    if (!result) throw new HttpError(404, "No match found for that city/country");
    return json(200, result);
  },

  "GET /admin/users": async ({ claims, q }) => {
    requireAdmin(claims);
    const email = q.email;
    if (!email) return json(200, await users.listAllUsers());
    if (email.includes('"')) throw new HttpError(400, "Invalid email");
    const found = await users.findUserByEmail(email);
    if (!found) throw new HttpError(404, "No user with that email");
    return json(200, found);
  },

  "GET /admin/users/{sub}": async ({ claims, p }) => {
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
      groups: found.map((x) => x.group).sort((a, b) => a.chapterName.localeCompare(b.chapterName)),
      upcoming: found
        .flatMap((x) => x.upcoming)
        .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)),
      past: found.flatMap((x) => x.past).sort((a, b) => b.date.localeCompare(a.date)),
    });
  },

  "PUT /admin/users/{sub}/admin": async ({ claims, userId, p }) => {
    requireAdmin(claims);
    await users.setAdminStatus(p.sub!, true);
    await audit.record(userId, "admin.grant", p.sub!);
    await notifications.createNotification({
      userId: p.sub!,
      type: "role_elevated",
      title: "You're now an Admin",
    });
    return json(200, {});
  },

  "DELETE /admin/users/{sub}/admin": async ({ claims, userId, p }) => {
    requireAdmin(claims);
    // A real, easy-to-hit lockout otherwise: the only path back from
    // "no Admins left" is a manual Cognito console/CLI fix (see
    // CLAUDE.md - the first Admin is seeded outside the app for the
    // same reason there's no in-app path to create one from scratch).
    if (p.sub === userId) throw new HttpError(400, "You can't remove your own Admin access");
    await users.setAdminStatus(p.sub!, false);
    await audit.record(userId, "admin.revoke", p.sub!);
    return json(200, {});
  },

  "GET /admin/users/{sub}/data-export": async ({ claims, userId, p }) => {
    // The same export for a request that arrives by email - an Admin
    // pulls it from the member's page (AdminMemberDetails.tsx).
    requireAdmin(claims);
    const exported = await personalData.exportPersonalData(p.sub!);
    await audit.record(userId, "user.data-export", p.sub!);
    return json(200, exported);
  },

  "DELETE /admin/users/{sub}": async ({ claims, userId, p }) => {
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
  },

  "PUT /admin/users/{sub}/test-new-user": async ({ event, claims, userId, p }) => {
    requireAdmin(claims);
    const { value } = parseBody(event, z.object({ value: z.boolean() }));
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
  },
};
