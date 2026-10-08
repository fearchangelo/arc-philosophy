// Meeting.date/time are stored as the chapter's own plain wall-clock
// values (SPEC.md's Meetings section) - "19:00 on 2026-10-14" means
// 7pm *in that chapter's timezone*, not UTC. Deciding whether a meeting
// has actually started needs the real instant that represents, not a
// calendar-date string comparison against the server's own (UTC) clock -
// comparing dates alone is wrong by up to ~14 hours depending where the
// chapter is (a chapter near UTC+13 crosses into its next local day long
// before the server does; one near UTC-10 crosses long after).

// Converts a wall-clock date+time in `timeZone` to the UTC instant it
// represents. No timezone library needed - Lambda's Node 22 runtime ships
// full ICU, so Intl.DateTimeFormat already knows every IANA zone's offset
// (including DST) for any given instant.
//
// Standard technique: read the wall-clock date+time as if it were UTC
// (a wrong guess, off by the zone's offset), then ask Intl what that
// guessed instant's wall-clock actually reads as in the target zone - the
// difference between the guess and that readback *is* the zone's offset
// at that instant, which corrects the guess into the real UTC instant.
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
    hourCycle: "h23", // "00".."23", not "24" at midnight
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

// Whether a meeting's start has already passed, as a real instant
// comparison rather than a calendar-date one.
export function hasMeetingStarted(
  date: string,
  time: string,
  timeZone: string,
  now = new Date(),
): boolean {
  return zonedTimeToUtc(date, time, timeZone).getTime() <= now.getTime();
}

// "What calendar date is it right now, in this timezone" - YYYY-MM-DD.
// Used as the floor for generating recurring dates (meetings/occurrences.ts),
// where there's no specific meeting instant yet to compare against, just
// "which calendar dates from today onward" - unlike hasMeetingStarted,
// this is intentionally date-only.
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
