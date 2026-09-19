// Recurring meetings are computed on read (RRULE-style expansion) rather
// than a cron that materializes rows ahead of time - see docs/PLAN.md's
// Stack section for why. A meeting only becomes a real DynamoDB item
// (meetings/repo.ts's `createMeeting`) once someone RSVPs to it or a
// Leader reports on it.

const DAY_MS = 24 * 60 * 60 * 1000;

function toDateOnly(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

// Returns the next `count` ISO dates (YYYY-MM-DD, UTC) that fall on
// `dayOfWeek` (0=Sunday..6=Saturday), starting from `from` (inclusive).
export function nextWeekdayDates(dayOfWeek: number, count: number, from = new Date()): string[] {
  if (dayOfWeek < 0 || dayOfWeek > 6) throw new Error("dayOfWeek must be 0-6");
  if (count < 0) throw new Error("count must be >= 0");

  const start = toDateOnly(from);
  const offset = (dayOfWeek - start.getUTCDay() + 7) % 7;
  const first = new Date(start.getTime() + offset * DAY_MS);

  const dates: string[] = [];
  for (let i = 0; i < count; i++) {
    dates.push(isoDate(new Date(first.getTime() + i * 7 * DAY_MS)));
  }
  return dates;
}
