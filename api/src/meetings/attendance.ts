import * as chapters from "../chapters/repo.js";
import * as membership from "../chapters/membership-repo.js";
import * as notifications from "../notifications/repo.js";
import { hasMeetingStarted } from "../lib/timezone.js";
import * as meetings from "./repo.js";
import * as tracking from "./rsvp-tracking.js";
import { buildHistories, type HistoryMeeting, type MemberHistory } from "./rsvp-history.js";
import { effectiveRsvpSettings, hoursBeforeStart, rsvpsClosed } from "./rsvp-settings.js";
import type {
  MeetingOrVirtual,
  RecurrenceRule,
  Rsvp,
  RsvpSettings,
  WaitlistEntry,
} from "../types.js";

// Spots, waitlist and RSVP history on top of meetings/repo.ts - the logic
// handler.ts's RSVP, queue, check-in and report routes share.

export interface RsvpState {
  rsvpSettings: RsvpSettings;
  /** null when the meeting has no capacity. */
  spotsLeft: number | null;
  waitlistCount: number;
  /** The caller's place in line (1 = next), null when not waitlisted. */
  waitlistPosition: number | null;
  rsvpsClosed: boolean;
}

// Per meeting, per caller. Costs nothing extra for a meeting with no
// capacity/waitlist (the default) - only those query their RSVPs/line.
export async function rsvpStateFor(
  meeting: MeetingOrVirtual,
  rule: RecurrenceRule | undefined,
  timeZone: string | undefined,
  userId: string,
  // Already-read rows for this meeting (meetings/siblings.ts) - a list
  // page reads every meeting's at once rather than two Queries per row.
  preloaded?: { going: Rsvp[]; waitlist: WaitlistEntry[] },
): Promise<RsvpState> {
  const settings = effectiveRsvpSettings(meeting, rule);
  const closed = timeZone ? rsvpsClosed(settings, meeting.date, meeting.time, timeZone) : false;
  if (settings.capacity === null && !settings.waitlist) {
    return {
      rsvpSettings: settings,
      spotsLeft: null,
      waitlistCount: 0,
      waitlistPosition: null,
      rsvpsClosed: closed,
    };
  }
  const [going, waitlist] = preloaded
    ? [preloaded.going, preloaded.waitlist]
    : await Promise.all([
        settings.capacity !== null
          ? meetings.listGoingMemberRsvps(meeting.chapterId, meeting.date)
          : Promise.resolve([]),
        settings.waitlist
          ? tracking.listWaitlist(meeting.chapterId, meeting.date)
          : Promise.resolve([]),
      ]);
  const position = waitlist.findIndex((w) => w.userId === userId);
  return {
    rsvpSettings: settings,
    spotsLeft: settings.capacity !== null ? Math.max(0, settings.capacity - going.length) : null,
    waitlistCount: waitlist.length,
    waitlistPosition: position >= 0 ? position + 1 : null,
    rsvpsClosed: closed,
  };
}

export interface MeetingContext {
  meeting: MeetingOrVirtual;
  rule: RecurrenceRule | undefined;
  timeZone: string;
  settings: RsvpSettings;
}

export async function meetingContext(
  chapterId: string,
  date: string,
): Promise<MeetingContext | undefined> {
  const [meeting, chapter, rule] = await Promise.all([
    meetings.getMeetingOrVirtual(chapterId, date),
    chapters.getChapter(chapterId),
    meetings.getRecurrence(chapterId),
  ]);
  if (!meeting || !chapter) return undefined;
  return {
    meeting,
    rule,
    timeZone: chapter.timezone,
    settings: effectiveRsvpSettings(meeting, rule),
  };
}

export function hoursBefore(ctx: MeetingContext | undefined, at = new Date()): number | null {
  return ctx ? hoursBeforeStart(ctx.meeting.date, ctx.meeting.time, ctx.timeZone, at) : null;
}

// A spot to someone on the waitlist: off the line, onto the RSVPs, logged,
// and told. `by` is the Facilitator who chose them, unset when it was
// automatic.
export async function promoteFromWaitlist(
  chapterId: string,
  date: string,
  userId: string,
  ctx: MeetingContext | undefined,
  by?: string,
): Promise<void> {
  await meetings.rsvp(chapterId, date, userId);
  await tracking.leaveWaitlist(chapterId, date, userId);
  await tracking.logRsvpEvent({
    chapterId,
    date,
    userId,
    action: "promoted",
    at: new Date().toISOString(),
    hoursBefore: hoursBefore(ctx),
    ...(by ? { by } : {}),
  });
  const chapter = await chapters.getChapter(chapterId);
  await notifications.createNotification({
    userId,
    type: "waitlist_promoted",
    title: `You're in! A spot opened up at ${chapter?.name ?? "your group"}'s meeting`,
    body: ctx ? `${date} at ${ctx.meeting.time} — ${ctx.meeting.address}` : date,
    link: `/chapters/${chapterId}/meetings/${date}`,
  });
}

// After someone going cancels: with auto-promotion on, the spot goes to
// the first person in line - but only while RSVPs are still open, so a
// late Saturday dropout doesn't drag someone in who's long made other
// plans (the Facilitator can still hand it out by hand).
export async function fillOpenSpot(chapterId: string, date: string, ctx: MeetingContext) {
  const { settings, meeting, timeZone } = ctx;
  if (!settings.waitlist || !settings.autoPromote || settings.capacity === null) return;
  if (hasMeetingStarted(meeting.date, meeting.time, timeZone)) return;
  if (rsvpsClosed(settings, meeting.date, meeting.time, timeZone)) return;
  const [going, waitlist] = await Promise.all([
    meetings.listGoingMemberRsvps(chapterId, date),
    tracking.listWaitlist(chapterId, date),
  ]);
  const next = waitlist[0];
  if (next && going.length < settings.capacity) {
    await promoteFromWaitlist(chapterId, date, next.userId, ctx);
  }
}

export interface ChapterHistory {
  meetings: Array<{ date: string; time: string }>;
  histories: Map<string, MemberHistory>;
  logs: Awaited<ReturnType<typeof tracking.listRsvpLog>>;
  names: Map<string, string>;
}

// The last `count` meetings that have happened (oldest first), and every
// member's outcome at each - what the queue's 8-week strips, the report
// and the CSV export are built from. `userId` narrows the log read to one
// member (their own timeline).
export async function chapterHistory(
  chapterId: string,
  timeZone: string,
  count: number,
  userId?: string,
): Promise<ChapterHistory> {
  const [past, logs, members] = await Promise.all([
    meetings.listPastMeetings(chapterId, timeZone, count),
    tracking.listRsvpLog(chapterId, userId),
    membership.listMembers(chapterId),
  ]);
  const window = [...past].reverse();
  const perMeeting = await Promise.all(
    window.map(async (m) => ({
      date: m.date,
      checkIns: await tracking.listCheckIns(chapterId, m.date),
      going: await meetings.listGoingMemberRsvps(chapterId, m.date),
    })),
  );
  const historyMeetings: HistoryMeeting[] = window.map((m) => ({ date: m.date, started: true }));
  const histories = buildHistories({
    meetings: historyMeetings,
    logs,
    checkIns: perMeeting.flatMap((p) => p.checkIns),
    going: new Map(perMeeting.map((p) => [p.date, new Set(p.going.map((r) => r.userId))])),
    timeZone,
  });
  if (userId) {
    for (const id of [...histories.keys()]) if (id !== userId) histories.delete(id);
  }
  return {
    meetings: window.map((m) => ({ date: m.date, time: m.time })),
    histories,
    logs,
    names: new Map(members.map((m) => [m.userId, m.userName ?? "Member"])),
  };
}
