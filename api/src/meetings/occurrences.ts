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

// Whether `date` (YYYY-MM-DD) is a live occurrence of `rule` - same weekday
// AND, for an interval > 1 week, aligned with `startDate`. Missing
// intervalWeeks/startDate (rules saved before those fields existed) always
// match on weekday alone, matching the old single-weekly behavior.
export function matchesRecurrence(rule: RecurrenceRule, date: string): boolean {
  const d = toDateOnly(new Date(`${date}T00:00:00Z`));
  if (d.getUTCDay() !== rule.dayOfWeek) return false;

  const intervalWeeks = rule.intervalWeeks ?? 1;
  if (intervalWeeks <= 1 || !rule.startDate) return true;

  const start = toDateOnly(new Date(`${rule.startDate}T00:00:00Z`));
  const weeksSinceStart = Math.round((d.getTime() - start.getTime()) / WEEK_MS);
  return weeksSinceStart >= 0 && weeksSinceStart % intervalWeeks === 0;
}

// Returns the next `count` ISO dates (YYYY-MM-DD, UTC) that are live
// occurrences of `rule`, starting from `from` (inclusive).
export function nextRecurringDates(rule: RecurrenceRule, count: number, from = new Date()): string[] {
  if (rule.dayOfWeek < 0 || rule.dayOfWeek > 6) throw new Error("dayOfWeek must be 0-6");
  if (count < 0) throw new Error("count must be >= 0");

  const start = toDateOnly(from);
  const offset = (rule.dayOfWeek - start.getUTCDay() + 7) % 7;
  const first = new Date(start.getTime() + offset * DAY_MS);
  const stepWeeks = Math.max(1, rule.intervalWeeks ?? 1);

  const dates: string[] = [];
  // Every weekday from `first` onward - matchesRecurrence's interval/anchor
  // check filters out the ones that don't land on this rule's cadence. The
  // `+ 52` weeks of slack covers a `startDate` far enough in the future
  // that early candidates all fail alignment.
  for (let weeksTried = 0; dates.length < count && weeksTried < count * stepWeeks + 52; weeksTried++) {
    const candidate = isoDate(new Date(first.getTime() + weeksTried * WEEK_MS));
    if (matchesRecurrence(rule, candidate)) dates.push(candidate);
  }
  return dates;
}
