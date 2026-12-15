// Mirrors api/src/lib/timezone.ts - no shared package between the two
// npm workspaces, so this is duplicated rather than imported. Keep the
// two in sync if either changes.
//
// Meeting.date/time are the chapter's own plain wall-clock values - "19:00
// on 2026-10-14" means 7pm *in that chapter's timezone*, not UTC or the
// viewer's own. Deciding whether a meeting has started needs the real
// instant that represents, not a calendar-date string comparison against
// the browser's own clock, which is wrong by up to ~14 hours depending
// where the chapter is relative to the viewer.
export function zonedTimeToUtc(date: string, time: string, timeZone: string): Date {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const guess = Date.UTC(year, month - 1, day, hour, minute);

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(guess));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const readBack = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );

  return new Date(guess - (readBack - guess));
}

export function hasMeetingStarted(
  date: string,
  time: string,
  timeZone: string,
  now = new Date(),
): boolean {
  return zonedTimeToUtc(date, time, timeZone).getTime() <= now.getTime();
}

/** How long a meeting runs (the same 2 hours native.ts's calendar events
 *  use) - how long the group page shows its Check-in shortcut. Check-in
 *  itself never closes. */
export const MEETING_LENGTH_MS = 2 * 60 * 60 * 1000;

/** Started, but not yet 2 hours ago. */
export function isMeetingInProgress(
  date: string,
  time: string,
  timeZone: string,
  now = new Date(),
): boolean {
  const start = zonedTimeToUtc(date, time, timeZone).getTime();
  return start <= now.getTime() && now.getTime() < start + MEETING_LENGTH_MS;
}

// "What calendar date is it right now, in this timezone" - YYYY-MM-DD.
export function localDateIn(timeZone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
