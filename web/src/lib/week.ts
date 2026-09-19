// Mirrors api/src/topics/week.ts - see that file's comment for the
// algorithm. Used here only to default the Collation page to the current
// week; the server is the source of truth for weekIds actually stored.
export function isoWeekId(date = new Date()): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const isoDayOfWeek = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - isoDayOfWeek);

  const isoYear = d.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const weekNumber = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);

  return `${isoYear}-W${String(weekNumber).padStart(2, "0")}`;
}
