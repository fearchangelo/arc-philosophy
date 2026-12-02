import type { CheckIn, RsvpLogEntry } from "../types.js";

// What happened with one member and one meeting, from the RSVP log plus
// check-ins - the squares in the RSVP queue/report's history strips.
//   came         checked in
//   no_show      flagged at check-in
//   excused      excused at check-in
//   late_cancel  cancelled inside the meeting's late-cancel window
//   cancelled    cancelled earlier than that
//   rsvped       still going when it happened, but nobody checked people
//                in, so whether they came isn't known
//   going        still going, meeting not happened yet
//   waitlist     only ever on the waitlist
//   none         no RSVP at all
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
  /** Meetings they RSVP'd to that have happened (anything but none/
   *  waitlist/going). */
  total: number;
  /** came + rsvped: kept the RSVP (rsvped = no check-in to confirm it). */
  kept: number;
  came: number;
  lateCancels: number;
  noShows: number;
  excused: number;
  cancelled: number;
}

export interface CancelPattern {
  /** 0 = Sunday, in the group's timezone. */
  weekday: number;
  partOfDay: "morning" | "afternoon" | "evening" | "night";
  avgHoursBefore: number;
}

export interface MemberHistory {
  outcomes: Outcome[];
  summary: HistorySummary;
  pattern: CancelPattern | null;
}

export interface HistoryMeeting {
  date: string;
  /** Whether the meeting has started (past meetings resolve going ->
   *  rsvped). */
  started: boolean;
}

const RSVP_STATE_ACTIONS = new Set([
  "going",
  "cancelled",
  "waitlisted",
  "left_waitlist",
  "promoted",
  "removed",
  "moved_to_waitlist",
]);

export function outcomeFor(
  meeting: HistoryMeeting,
  logs: RsvpLogEntry[],
  checkIn: CheckIn | undefined,
  currentlyGoing: boolean,
): Outcome {
  if (checkIn?.status === "here") return "came";
  if (checkIn?.status === "no_show") return "no_show";
  if (checkIn?.status === "excused") return "excused";
  const last = [...logs].reverse().find((l) => RSVP_STATE_ACTIONS.has(l.action));
  if (last?.action === "cancelled") return last.late ? "late_cancel" : "cancelled";
  // A Facilitator took them off: not their cancellation, so it leaves no
  // mark on their record.
  if (last?.action === "removed") return "none";
  if (
    last?.action === "waitlisted" ||
    last?.action === "left_waitlist" ||
    last?.action === "moved_to_waitlist"
  ) {
    return "waitlist";
  }
  if (last || currentlyGoing) return meeting.started ? "rsvped" : "going";
  return "none";
}

export function summarize(outcomes: Outcome[]): HistorySummary {
  const count = (o: Outcome) => outcomes.filter((x) => x === o).length;
  const came = count("came");
  const rsvped = count("rsvped");
  const lateCancels = count("late_cancel");
  const noShows = count("no_show");
  const excused = count("excused");
  const cancelled = count("cancelled");
  return {
    total: came + rsvped + lateCancels + noShows + excused + cancelled,
    kept: came + rsvped,
    came,
    lateCancels,
    noShows,
    excused,
    cancelled,
  };
}

function partOfDay(hour: number): CancelPattern["partOfDay"] {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 22) return "evening";
  return "night";
}

function mode<T>(values: T[]): T {
  const counts = new Map<T, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// "Usually cancels Friday evening, ~17h before" - only once there are at
// least two late cancels to see a habit in.
export function cancelPattern(logs: RsvpLogEntry[], timeZone: string): CancelPattern | null {
  const late = logs.filter((l) => l.action === "cancelled" && l.late);
  if (late.length < 2) return null;
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "numeric",
    hourCycle: "h23",
  });
  const parts = late.map((l) => {
    const p = fmt.formatToParts(new Date(l.at));
    return {
      weekday: WEEKDAYS.indexOf(p.find((x) => x.type === "weekday")?.value ?? "Sun"),
      hour: Number(p.find((x) => x.type === "hour")?.value ?? 0),
    };
  });
  const withHours = late.filter((l) => l.hoursBefore !== null);
  return {
    weekday: mode(parts.map((p) => p.weekday)),
    partOfDay: mode(parts.map((p) => partOfDay(p.hour))),
    avgHoursBefore: withHours.length
      ? Math.round(withHours.reduce((sum, l) => sum + (l.hoursBefore ?? 0), 0) / withHours.length)
      : 0,
  };
}

// Every member who appears anywhere in the window (log, check-in or a
// current RSVP), with one outcome per meeting, oldest meeting first.
export function buildHistories(input: {
  meetings: HistoryMeeting[];
  logs: RsvpLogEntry[];
  checkIns: CheckIn[];
  /** date -> userIds currently going (stored RSVPs, no Facilitators). */
  going: Map<string, Set<string>>;
  timeZone: string;
}): Map<string, MemberHistory> {
  const dates = new Set(input.meetings.map((m) => m.date));
  const logs = input.logs.filter((l) => dates.has(l.date));
  const checkIns = input.checkIns.filter((c) => dates.has(c.date));
  const users = new Set<string>([
    ...logs.map((l) => l.userId),
    ...checkIns.map((c) => c.userId),
    ...[...input.going.entries()].filter(([d]) => dates.has(d)).flatMap(([, ids]) => [...ids]),
  ]);
  const result = new Map<string, MemberHistory>();
  for (const userId of users) {
    const mine = logs.filter((l) => l.userId === userId);
    const outcomes = input.meetings.map((m) =>
      outcomeFor(
        m,
        mine.filter((l) => l.date === m.date),
        checkIns.find((c) => c.userId === userId && c.date === m.date),
        Boolean(input.going.get(m.date)?.has(userId)),
      ),
    );
    result.set(userId, {
      outcomes,
      summary: summarize(outcomes),
      pattern: cancelPattern(mine, input.timeZone),
    });
  }
  return result;
}

/** When they first said Going (or joined the waitlist) for that meeting. */
export function firstRsvpAt(logs: RsvpLogEntry[], userId: string, date: string): string | null {
  return (
    logs.find(
      (l) =>
        l.userId === userId &&
        l.date === date &&
        (l.action === "going" || l.action === "waitlisted"),
    )?.at ?? null
  );
}
