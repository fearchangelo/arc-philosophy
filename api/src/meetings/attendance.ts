import * as chapters from "../chapters/repo.js";
import * as membership from "../chapters/membership-repo.js";
import * as notifications from "../notifications/repo.js";
import { hasMeetingStarted, localDateIn } from "../lib/timezone.js";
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
// A meeting's settings as they apply right now. The check-in setting only
// decides whether check-in is offered ahead of the start: once a meeting
// has started, its Facilitators can always record or correct who came,
// however long ago it was and whether or not it was turned on.
function currentSettings(
  meeting: MeetingOrVirtual,
  rule: RecurrenceRule | undefined,
  timeZone: string | undefined,
): RsvpSettings {
  const settings = effectiveRsvpSettings(meeting, rule);
  const started = Boolean(timeZone && hasMeetingStarted(meeting.date, meeting.time, timeZone));
  return started ? { ...settings, checkIn: true } : settings;
}

export async function rsvpStateFor(
  meeting: MeetingOrVirtual,
  rule: RecurrenceRule | undefined,
  timeZone: string | undefined,
  userId: string,
  // Already-read rows for this meeting (meetings/siblings.ts) - a list
  // page reads every meeting's at once rather than two Queries per row.
  preloaded?: { going: Rsvp[]; waitlist: WaitlistEntry[] },
): Promise<RsvpState> {
  const settings = currentSettings(meeting, rule, timeZone);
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
    settings: currentSettings(meeting, rule, chapter.timezone),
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
// `skipUserId`: someone a Facilitator just moved to the waitlist - the
// spot they left isn't handed straight back to them.
export async function fillOpenSpot(
  chapterId: string,
  date: string,
  ctx: MeetingContext,
  skipUserId?: string,
) {
  const { settings, meeting, timeZone } = ctx;
  if (!settings.waitlist || !settings.autoPromote || settings.capacity === null) return;
  if (hasMeetingStarted(meeting.date, meeting.time, timeZone)) return;
  if (rsvpsClosed(settings, meeting.date, meeting.time, timeZone)) return;
  const [going, waitlist] = await Promise.all([
    meetings.listGoingMemberRsvps(chapterId, date),
    tracking.listWaitlist(chapterId, date),
  ]);
  const next = waitlist.find((w) => w.userId !== skipUserId);
  if (next && going.length < settings.capacity) {
    await promoteFromWaitlist(chapterId, date, next.userId, ctx);
  }
}

// A Facilitator/Admin taking a member off a meeting - their RSVP, or
// their place on the waitlist. Logged as "removed", never "cancelled": it
// isn't the member's own cancellation, so it doesn't count against their
// record (rsvp-history.ts). A freed spot goes to the waitlist when
// auto-promotion is on. Returns what they had, null when nothing (a
// Facilitator's implicit RSVP isn't an item and can't be removed).
export async function removeFromMeeting(
  chapterId: string,
  date: string,
  userId: string,
  by: string,
  ctx?: MeetingContext,
): Promise<"going" | "waitlist" | null> {
  const context = ctx ?? (await meetingContext(chapterId, date));
  const log = () =>
    tracking.logRsvpEvent({
      chapterId,
      date,
      userId,
      action: "removed",
      at: new Date().toISOString(),
      hoursBefore: hoursBefore(context),
      by,
    });
  if (await tracking.getWaitlistEntry(chapterId, date, userId)) {
    await tracking.leaveWaitlist(chapterId, date, userId);
    await log();
    return "waitlist";
  }
  const rsvp = await meetings.getRsvp(chapterId, date, userId);
  if (!rsvp || rsvp.facilitator) return null;
  await meetings.cancelRsvp(chapterId, date, userId);
  await log();
  if (context) await fillOpenSpot(chapterId, date, context);
  return "going";
}

// The same, for every meeting of the group that hasn't started yet - one
// Query finds where they're going or waiting (meetings/repo.ts's
// listMeetingSiblingsInRange). Returns the dates they were taken off.
export async function removeFromUpcomingMeetings(
  chapterId: string,
  userId: string,
  by: string,
  timeZone: string,
): Promise<string[]> {
  const siblings = await meetings.listMeetingSiblingsInRange(
    chapterId,
    localDateIn(timeZone),
    "9999-12-31",
  );
  const dates = [
    ...new Set(
      [...siblings.rsvps, ...siblings.waitlist]
        .filter((r) => r.userId === userId)
        .map((r) => r.date),
    ),
  ].sort();
  const removed: string[] = [];
  for (const date of dates) {
    const ctx = await meetingContext(chapterId, date);
    if (ctx && hasMeetingStarted(date, ctx.meeting.time, ctx.timeZone)) continue;
    if (await removeFromMeeting(chapterId, date, userId, by, ctx)) removed.push(date);
  }
  return removed;
}

// A Facilitator/Admin moving someone who's going to the back of the
// waitlist. False when they weren't going (or are a Facilitator).
export async function moveToWaitlist(
  chapterId: string,
  date: string,
  userId: string,
  by: string,
  ctx: MeetingContext,
): Promise<boolean> {
  const rsvp = await meetings.getRsvp(chapterId, date, userId);
  if (!rsvp || rsvp.facilitator) return false;
  await meetings.cancelRsvp(chapterId, date, userId);
  await tracking.joinWaitlist(chapterId, date, userId);
  await tracking.logRsvpEvent({
    chapterId,
    date,
    userId,
    action: "moved_to_waitlist",
    at: new Date().toISOString(),
    hoursBefore: hoursBefore(ctx),
    by,
  });
  await fillOpenSpot(chapterId, date, ctx, userId);
  return true;
}

// What the member is told (in-app and push) when a Facilitator takes them
// off, or moves them to the waitlist. `dates` is what they were taken off
// - more than one means "this group's upcoming meetings", and the link
// goes to the group's meetings instead, where they can RSVP again week
// by week. The web app shows its own translated wording for these types
// (Notifications.tsx); this English text is the push.
const RSVP_AGAIN =
  "This opens the space for someone who'll attend. You can RSVP again, or update your RSVP for the weeks you know you'll attend.";

export async function notifyRemovedFromMeetings(
  chapterId: string,
  userId: string,
  dates: string[],
): Promise<void> {
  if (dates.length === 0) return;
  const name = (await chapters.getChapter(chapterId))?.name ?? "your group";
  const several = dates.length > 1;
  await notifications.createNotification({
    userId,
    type: "rsvp_removed",
    title: several
      ? `A facilitator took you off ${name}'s upcoming meetings`
      : `A facilitator took you off ${name}'s meeting on ${dates[0]}`,
    body: RSVP_AGAIN,
    link: several
      ? `/chapters/${chapterId}/meetings`
      : `/chapters/${chapterId}/meetings/${dates[0]}`,
  });
}

export async function notifyMovedToWaitlist(
  chapterId: string,
  userId: string,
  date: string,
): Promise<void> {
  const name = (await chapters.getChapter(chapterId))?.name ?? "your group";
  await notifications.createNotification({
    userId,
    type: "rsvp_waitlisted",
    title: `A facilitator moved you to the waitlist for ${name}'s meeting on ${date}`,
    body: "This opens the space for someone who'll attend. You'll get a spot if one opens up, and you can update your RSVP for the weeks you know you'll attend.",
    link: `/chapters/${chapterId}/meetings/${date}`,
  });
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
