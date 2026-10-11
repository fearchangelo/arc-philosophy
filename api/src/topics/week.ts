// ISO 8601 week identifier ("2026-W08") - used to key both the global
// weekly topic and any per-chapter override to the same week, regardless
// of which day within that week either is set (SPEC.md's Weekly Topic:
// published "every Sunday", but a Leader's override isn't time-restricted).
export function isoWeekId(date = new Date()): string {
  // Copy, then shift to the Thursday of this ISO week - the ISO week
  // number is defined as the week containing that Thursday, which is the
  // standard trick for computing it without a date library.
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const isoDayOfWeek = d.getUTCDay() || 7; // Monday=1 .. Sunday=7
  d.setUTCDate(d.getUTCDate() + 4 - isoDayOfWeek);

  const isoYear = d.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const weekNumber = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);

  return `${isoYear}-W${String(weekNumber).padStart(2, "0")}`;
}

// The week a Weekly Topic applies to. Topics are published on Sunday for
// the week ahead (SPEC.md's Weekly Topic), so a topic week runs Sunday
// through Saturday - shifting by one day makes Sunday share the
// *following* Monday's ISO week id. Plain isoWeekId (Monday-Sunday) keyed
// a Sunday publish to the week that was just ending, so the coming week's
// meetings never found it. Use this for every topic publish/lookup;
// isoWeekId stays for analytics and collation, which are true ISO weeks.
export function topicWeekId(date = new Date()): string {
  return isoWeekId(new Date(date.getTime() + 86_400_000));
}
