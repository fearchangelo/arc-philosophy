// Attendance tracking on top of meetings: the RSVP queue, waitlist, check-in, reliability reports and a Facilitator's member notes.

import { hasMeetingStarted } from "../../lib/timezone.js";
import * as chapters from "../../chapters/repo.js";
import * as membership from "../../chapters/membership-repo.js";
import * as meetings from "../../meetings/repo.js";
import * as tracking from "../../meetings/rsvp-tracking.js";
import * as attendance from "../../meetings/attendance.js";
import {
  firstRsvpAt,
  outcomeFor,
  summarize,
  type MemberHistory,
} from "../../meetings/rsvp-history.js";
import * as audit from "../../admin/audit-repo.js";
import { HttpError, json } from "../respond.js";
import {
  parsePositiveInt,
  requireLeaderOrAdmin,
  toHttpError,
  type RouteTable,
  parseBody,
} from "./common.js";
import { z } from "zod";
import { text } from "./validate.js";

// How many past meetings the RSVP queue/check-in history strips cover.
export const HISTORY_STRIP_MEETINGS = 8;

// A member with nothing in the window still gets a full (empty) record.
export function historyFor(history: attendance.ChapterHistory, memberId: string): MemberHistory {
  const found = history.histories.get(memberId);
  if (found) return found;
  const outcomes = history.meetings.map(() => "none" as const);
  return { outcomes, summary: summarize(outcomes), pattern: null };
}

// For the routes that change who's on a meeting's RSVP list: the meeting
// has to exist and not have started - after that the list is the record
// of who said they'd come.
async function upcomingMeetingContext(
  chapterId: string,
  date: string,
): Promise<attendance.MeetingContext> {
  const ctx = await attendance.meetingContext(chapterId, date);
  if (!ctx) throw new HttpError(404, "Meeting not found");
  if (hasMeetingStarted(date, ctx.meeting.time, ctx.timeZone)) {
    throw new HttpError(400, "This meeting has already started");
  }
  return ctx;
}

export const routes: RouteTable = {
  "GET /chapters/{chapterId}/meetings/{date}/rsvp-queue": async ({ claims, userId, p }) => {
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
        // Taken off by a Facilitator since: not a cancellation of theirs.
        if (mine[mine.length - 1]?.action === "removed") return null;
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
      // Once it has started the lists are history - no more removing or
      // moving people (the routes below refuse too).
      started: hasMeetingStarted(p.date!, ctx.meeting.time, ctx.timeZone),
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
  },

  "POST /chapters/{chapterId}/meetings/{date}/waitlist/{userId}/promote": async ({
    claims,
    userId,
    p,
  }) => {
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
    await audit.record(userId, "meeting.waitlist.promote", `${p.chapterId}:${p.date}:${p.userId}`);
    return json(204, {});
  },

  "DELETE /chapters/{chapterId}/meetings/{date}/rsvps/{userId}": async ({
    claims,
    userId,
    p,
    q,
  }) => {
    // RsvpQueue.tsx's "Remove" - a Facilitator takes someone off the
    // meeting (their RSVP, or their place on the waitlist) to open the
    // spot for someone who'll come. ?upcoming=1 also takes them off every
    // other upcoming meeting of the group. The member is told, and can
    // RSVP again.
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    const ctx = await upcomingMeetingContext(p.chapterId!, p.date!);
    const had = await attendance.removeFromMeeting(p.chapterId!, p.date!, p.userId!, userId, ctx);
    if (!had) throw new HttpError(404, "That member isn't on this meeting's RSVP list");
    const removedDates = [p.date!];
    if (q.upcoming === "1") {
      removedDates.push(
        ...(await attendance.removeFromUpcomingMeetings(
          p.chapterId!,
          p.userId!,
          userId,
          ctx.timeZone,
        )),
      );
    }
    await audit.record(
      userId,
      q.upcoming === "1" ? "meeting.rsvp.remove-upcoming" : "meeting.rsvp.remove",
      `${p.chapterId}:${p.date}:${p.userId}`,
    );
    await attendance.notifyRemovedFromMeetings(p.chapterId!, p.userId!, removedDates);
    return json(200, { removedDates });
  },

  "POST /chapters/{chapterId}/meetings/{date}/rsvps/{userId}/waitlist": async ({
    claims,
    userId,
    p,
  }) => {
    // RsvpQueue.tsx's "Move to waitlist" - from going to the back of the
    // line. Only where the meeting has a waitlist at all.
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    const ctx = await upcomingMeetingContext(p.chapterId!, p.date!);
    if (!ctx.settings.waitlist) {
      throw new HttpError(400, "This meeting doesn't have a waitlist");
    }
    if (!(await attendance.moveToWaitlist(p.chapterId!, p.date!, p.userId!, userId, ctx))) {
      throw new HttpError(404, "That member isn't going to this meeting");
    }
    await audit.record(userId, "meeting.rsvp.waitlist", `${p.chapterId}:${p.date}:${p.userId}`);
    await attendance.notifyMovedToWaitlist(p.chapterId!, p.userId!, p.date!);
    return json(204, {});
  },

  "GET /chapters/{chapterId}/meetings/{date}/check-in": async ({ claims, userId, p }) => {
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
    const listed = new Set([...goingRsvps.map((r) => r.userId), ...waitlist.map((w) => w.userId)]);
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
  },

  "PUT /chapters/{chapterId}/meetings/{date}/check-in/{userId}": async ({
    event,
    claims,
    userId,
    p,
  }) => {
    // One tap on CheckIn.tsx - checks someone in ({here: true}) or
    // undoes it ({here: false}).
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    const ctx = await attendance.meetingContext(p.chapterId!, p.date!);
    if (!ctx) throw new HttpError(404, "Meeting not found");
    if (!ctx.settings.checkIn) {
      throw new HttpError(400, "Check-in isn't turned on for this meeting");
    }
    if (parseBody(event, z.object({ here: z.boolean().default(false) })).here) {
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
  },

  "POST /chapters/{chapterId}/meetings/{date}/check-in/finish": async ({
    event,
    claims,
    userId,
    p,
  }) => {
    // NoShows.tsx's Save - everyone going who wasn't checked in gets
    // the outcome picked for them (no-show unless excused or "was
    // here"), and the headcount becomes the meeting's attendance.
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    const ctx = await attendance.meetingContext(p.chapterId!, p.date!);
    if (!ctx) throw new HttpError(404, "Meeting not found");
    if (!ctx.settings.checkIn) {
      throw new HttpError(400, "Check-in isn't turned on for this meeting");
    }
    const { outcomes } = parseBody(
      event,
      z.object({
        outcomes: z.record(z.string(), z.enum(["here", "excused", "no_show"])).default({}),
      }),
    );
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
  },

  "GET /chapters/{chapterId}/rsvp-report": async ({ claims, userId, p, q }) => {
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
              (a.summary.noShows + a.summary.lateCancels) || a.userName.localeCompare(b.userName),
        ),
    });
  },

  "GET /chapters/{chapterId}/rsvp-export": async ({ claims, userId, p, q }) => {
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
  },

  "GET /chapters/{chapterId}/members/{userId}/rsvp-history": async ({ claims, userId, p }) => {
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
  },

  "PUT /chapters/{chapterId}/members/{userId}/note": async ({ event, claims, userId, p }) => {
    // A Facilitator's private note on a member (e.g. "asked to stop
    // spot-hogging, Oct 9") - never shown to the member.
    await requireLeaderOrAdmin(claims, p.chapterId!, userId);
    const { note } = parseBody(event, z.object({ note: text(2000).default("") }));
    await tracking.setMemberNote(p.chapterId!, p.userId!, note, userId);
    await audit.record(userId, "member.note.set", `${p.chapterId}:${p.userId}`);
    return json(204, {});
  },
};
