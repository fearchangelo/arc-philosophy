// Recurring meetings are computed on read (RRULE-style expansion) rather
// than a cron that materializes rows ahead of time - see docs/PLAN.md's
// Stack section for why. A meeting only becomes a real DynamoDB item
// (meetings/repo.ts's `createMeeting`) once someone RSVPs to it or a
// Leader reports on it.

import type { RecurrenceRule } from "../types.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

function toDateOnly(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

// Sunday of the calendar week containing `d` - the unit alternateDayOfWeek
// counts by (see matchesRecurrence below), since "every other week" only
// means something once weeks are pinned to a consistent start, not just
// counted as raw 7-day chunks from an arbitrary anchor.
function startOfWeek(d: Date): Date {
  return new Date(d.getTime() - d.getUTCDay() * DAY_MS);
}

// Whether `date` (YYYY-MM-DD) is a live occurrence of `rule`.
//
// Plain case (no alternateDayOfWeek): same weekday AND, for an interval >
// 1 week, aligned with `startDate`. Missing intervalWeeks/startDate (rules
// saved before those fields existed) always match on weekday alone,
// matching the old single-weekly behavior.
//
// Alternating case: the calendar week containing `startDate` uses
// `dayOfWeek`; the next calendar week uses `alternateDayOfWeek`; and so
// on. intervalWeeks is ignored here - alternating two weekdays within
// every week and skipping whole weeks aren't combined.
export function matchesRecurrence(rule: RecurrenceRule, date: string): boolean {
  const d = toDateOnly(new Date(`${date}T00:00:00Z`));

  if (rule.alternateDayOfWeek != null) {
    if (d.getUTCDay() !== rule.dayOfWeek && d.getUTCDay() !== rule.alternateDayOfWeek) {
      return false;
    }
    // No anchor to alternate from - every occurrence of either weekday
    // matches, same permissive fallback as the plain case's missing
    // startDate.
    if (!rule.startDate) return true;

    const start = toDateOnly(new Date(`${rule.startDate}T00:00:00Z`));
    const weeksSinceStart = Math.round(
      (startOfWeek(d).getTime() - startOfWeek(start).getTime()) / WEEK_MS,
    );
    if (weeksSinceStart < 0) return false;
    const activeDay = weeksSinceStart % 2 === 0 ? rule.dayOfWeek : rule.alternateDayOfWeek;
    return d.getUTCDay() === activeDay;
  }

  if (d.getUTCDay() !== rule.dayOfWeek) return false;

  const intervalWeeks = rule.intervalWeeks ?? 1;
  if (intervalWeeks <= 1 || !rule.startDate) return true;

  const start = toDateOnly(new Date(`${rule.startDate}T00:00:00Z`));
  const weeksSinceStart = Math.round((d.getTime() - start.getTime()) / WEEK_MS);
  return weeksSinceStart >= 0 && weeksSinceStart % intervalWeeks === 0;
}

// Returns the next `count` ISO dates (YYYY-MM-DD, UTC) that are live
// occurrences of `rule`, starting from `from` (inclusive).
export function nextRecurringDates(
  rule: RecurrenceRule,
  count: number,
  from = new Date(),
): string[] {
  if (rule.dayOfWeek < 0 || rule.dayOfWeek > 6) throw new Error("dayOfWeek must be 0-6");
  if (count < 0) throw new Error("count must be >= 0");

  const start = toDateOnly(from);
  const stepWeeks = Math.max(1, rule.intervalWeeks ?? 1);

  const dates: string[] = [];
  // Day-by-day, not week-by-week jumps from a single fixed weekday - an
  // alternating rule's second weekday would otherwise never be reached
  // (every candidate would land back on the same day of the week it
  // started from). The generous cap covers a slow cadence (e.g. every 4
  // weeks) needing many calendar days to accumulate `count` real
  // occurrences.
  const maxDaysTried = (count * stepWeeks + 52) * 7;
  for (let daysTried = 0; dates.length < count && daysTried < maxDaysTried; daysTried++) {
    const candidate = isoDate(new Date(start.getTime() + daysTried * DAY_MS));
    if (matchesRecurrence(rule, candidate)) dates.push(candidate);
  }
  return dates;
}
