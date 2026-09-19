import { listMeetingsInRange } from "../meetings/repo.js";
import { isoWeekId } from "../topics/week.js";

export interface WeeklyStats {
  weekId: string;
  meetings: number;
  attendance: number;
}

export interface AnalyticsSummary {
  fromDate: string;
  toDate: string;
  totalMeetings: number;
  chaptersActive: number;
  meetingsWithAttendanceReported: number;
  totalAttendance: number;
  averageAttendance: number | null;
  byWeek: WeeklyStats[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_WEEKS = 8;

// See docs/PLAN.md's Stack section: this queries GSI1 (meetings/repo.ts's
// listMeetingsInRange) rather than scanning the table, so cost stays flat
// as chat/audit volume grows independently of meeting count.
export async function getAnalyticsSummary(weeks = DEFAULT_WEEKS, now = new Date()): Promise<AnalyticsSummary> {
  const toDate = now.toISOString().slice(0, 10);
  const fromDate = new Date(now.getTime() - weeks * 7 * DAY_MS).toISOString().slice(0, 10);

  const meetings = await listMeetingsInRange(fromDate, toDate);

  const chaptersActive = new Set(meetings.map((m) => m.chapterId)).size;
  const reported = meetings.filter((m) => m.attendanceCount !== null);
  const totalAttendance = reported.reduce((sum, m) => sum + (m.attendanceCount ?? 0), 0);

  const byWeekMap = new Map<string, WeeklyStats>();
  for (const m of meetings) {
    const weekId = isoWeekId(new Date(`${m.date}T00:00:00Z`));
    const entry = byWeekMap.get(weekId) ?? { weekId, meetings: 0, attendance: 0 };
    entry.meetings += 1;
    entry.attendance += m.attendanceCount ?? 0;
    byWeekMap.set(weekId, entry);
  }

  return {
    fromDate,
    toDate,
    totalMeetings: meetings.length,
    chaptersActive,
    meetingsWithAttendanceReported: reported.length,
    totalAttendance,
    averageAttendance: reported.length > 0 ? totalAttendance / reported.length : null,
    byWeek: [...byWeekMap.values()].sort((a, b) => a.weekId.localeCompare(b.weekId)),
  };
}
