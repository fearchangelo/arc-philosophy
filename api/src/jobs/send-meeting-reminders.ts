import { getChapter, listChapters } from "../chapters/repo.js";
import { listMembers } from "../chapters/membership-repo.js";
import { getRsvp, listUpcomingMeetings } from "../meetings/repo.js";
import { publishAllMeetingOgSnapshots } from "../meetings/og-snapshot.js";
import { createNotification } from "../notifications/repo.js";
import { localDateIn } from "../lib/timezone.js";

const DAY_MS = 24 * 60 * 60 * 1000;
// Reminders go out from this hour of the group's own local morning.
const MORNING_HOUR = 8;
// Reminders never look past the coming Sunday, so there's no need to list
// the whole 30 weeks a group's page shows.
const REMINDER_DAYS_AHEAD = 7;

function localHourIn(timeZone: string, now: Date): number {
  const hour = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" })
    .formatToParts(now)
    .find((p) => p.type === "hour")?.value;
  return Number(hour);
}

// Calendar-date arithmetic on a YYYY-MM-DD string.
function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function isMonday(date: string): boolean {
  return new Date(`${date}T00:00:00Z`).getUTCDay() === 1;
}

// EventBridge Scheduler target (infra/lib/constructs/meeting-reminder-job.ts),
// firing hourly so each group gets its reminders in its own morning
// (from MORNING_HOUR local), wherever it is. Two reminders, both only to
// members who haven't RSVP'd:
// - Monday morning: "is meeting this week" for meetings Tuesday-Sunday.
// - Meeting day morning: "is meeting today" (a Monday meeting only gets
//   this one, not both at once).
// "Only once for each meeting" is enforced by createNotification's
// idempotencyId (see notifications/repo.ts), not by this job's cadence,
// so every later hourly run that morning (or a missed one) can't double-
// or under-notify anyone.
export async function sendMeetingReminders(now = new Date()): Promise<number> {
  const chapterList = (await listChapters()).filter((c) => c.status === "active");
  let sent = 0;

  for (const chapterSummary of chapterList) {
    // listChapters only returns the denormalized directory copy - no
    // timezone on it (see ChapterSummary's comment) - so the real Chapter
    // record is needed here too, same as every other per-meeting
    // past/upcoming decision (meetings/repo.ts's hasMeetingStarted).
    const chapter = await getChapter(chapterSummary.id);
    if (!chapter) continue;
    if (localHourIn(chapter.timezone, now) < MORNING_HOUR) continue;

    const today = localDateIn(chapter.timezone, now);
    const weekEnd = isMonday(today) ? addDays(today, 6) : today;
    // listUpcomingMeetings already drops meetings that have started.
    const upcoming = (
      await listUpcomingMeetings(chapter.id, chapter.timezone, REMINDER_DAYS_AHEAD, now)
    ).filter((m) => m.date >= today && m.date <= weekEnd);
    if (upcoming.length === 0) continue;

    const members = await listMembers(chapter.id);

    for (const meeting of upcoming) {
      const isToday = meeting.date === today;
      for (const member of members) {
        const rsvp = await getRsvp(chapter.id, meeting.date, member.userId);
        if (rsvp) continue;

        // The title/body are also the push text. The app's inbox renders
        // its own localized version with the group's logo
        // (web/src/pages/Notifications.tsx).
        const created = await createNotification(
          isToday
            ? {
                userId: member.userId,
                type: "meeting_today",
                title: `${chapter.name} is meeting today.`,
                body: "Confirm your attendance.",
                link: `/chapters/${chapter.id}/meetings/${meeting.date}`,
                idempotencyId: `meeting-today-${chapter.id}-${meeting.date}`,
              }
            : {
                userId: member.userId,
                type: "meeting_reminder",
                title: `${chapter.name} is meeting this week.`,
                body: "Confirm your attendance!",
                link: `/chapters/${chapter.id}/meetings/${meeting.date}`,
                idempotencyId: `meeting-reminder-${chapter.id}-${meeting.date}`,
              },
        );
        if (created) sent++;
      }
    }
  }

  return sent;
}

// Three schedules invoke this (infra/lib/constructs/meeting-reminder-job.ts):
// the hourly one passes { task: "reminders" }; the daily one and the
// Sunday-evening one (right after the weekly topic is published) pass
// { task: "og-snapshots" } to only refresh meeting link previews.
export async function handler(event?: { task?: string }): Promise<void> {
  if (event?.task === "reminders") {
    const sent = await sendMeetingReminders();
    console.log(`Sent ${sent} meeting reminder notification(s)`);
  }
  if (event?.task === "reminders") return;
  // Meeting link previews (meetings/og-snapshot.ts): picks up dates newly
  // entering the upcoming window and any topic change.
  const chapters = await publishAllMeetingOgSnapshots();
  console.log(`Refreshed meeting link previews for ${chapters} chapter(s)`);
}
