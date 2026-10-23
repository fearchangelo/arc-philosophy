import { getChapter, listChapters } from "../chapters/repo.js";
import { listMembers } from "../chapters/membership-repo.js";
import { getRsvp, listUpcomingMeetings } from "../meetings/repo.js";
import { publishAllMeetingOgSnapshots } from "../meetings/og-snapshot.js";
import { createNotification } from "../notifications/repo.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const REMINDER_WINDOW_DAYS = 7;

function isWithinReminderWindow(date: string, now: Date): boolean {
  const today = now.toISOString().slice(0, 10);
  // Today plus the next 6 days - 7 days in all, so a meeting a week from
  // today isn't "this week" yet.
  const cutoff = new Date(now.getTime() + (REMINDER_WINDOW_DAYS - 1) * DAY_MS)
    .toISOString()
    .slice(0, 10);
  return date >= today && date <= cutoff;
}

// EventBridge Scheduler target (infra/lib/constructs/meeting-reminder-job.ts),
// firing daily. For every active chapter's meeting in the next 7 days (today included),
// notifies every member who hasn't RSVP'd yet - "only once for each
// meeting" is enforced by createNotification's idempotencyId (see
// notifications/repo.ts), not by this job's own cadence, so running it
// more than once a day (or missing a day) can't double- or under-notify
// anyone.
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
    const upcoming = (
      await listUpcomingMeetings(chapter.id, chapter.timezone, undefined, now)
    ).filter((m) => isWithinReminderWindow(m.date, now));
    if (upcoming.length === 0) continue;

    const members = await listMembers(chapter.id);

    for (const meeting of upcoming) {
      for (const member of members) {
        const rsvp = await getRsvp(chapter.id, meeting.date, member.userId);
        if (rsvp) continue;

        const created = await createNotification({
          userId: member.userId,
          type: "meeting_reminder",
          // Also the push text. The app's inbox renders its own localized
          // version with the group's logo (web/src/pages/Notifications.tsx).
          title: `${chapter.name} is meeting this week.`,
          body: "Confirm your attendance!",
          link: `/chapters/${chapter.id}/meetings/${meeting.date}`,
          idempotencyId: `meeting-reminder-${chapter.id}-${meeting.date}`,
        });
        if (created) sent++;
      }
    }
  }

  return sent;
}

// Two schedules invoke this (infra/lib/constructs/meeting-reminder-job.ts):
// the daily run does both jobs; the Sunday-evening one passes
// { task: "og-snapshots" } to only refresh meeting link previews right
// after the weekly topic is published, without sending reminders early.
export async function handler(event?: { task?: string }): Promise<void> {
  if (event?.task !== "og-snapshots") {
    const sent = await sendMeetingReminders();
    console.log(`Sent ${sent} meeting reminder notification(s)`);
  }
  // Meeting link previews (meetings/og-snapshot.ts): picks up dates newly
  // entering the upcoming window and any topic change.
  const chapters = await publishAllMeetingOgSnapshots();
  console.log(`Refreshed meeting link previews for ${chapters} chapter(s)`);
}
