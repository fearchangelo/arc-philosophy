import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { Meeting, RecurrenceRule } from "../lib/types";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const INTERVAL_LABELS: Record<number, string> = {
  1: "every week",
  2: "every 2 weeks",
  4: "every month",
};

function formatTime12h(time: string): string {
  const [h, m] = time.split(":").map(Number);
  const period = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${period}`;
}

function formatPillDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

// Shown both to a signed-in non-member previewing the chapter (before
// joining) and to existing members - a chapter's recurring schedule and
// its next meeting's RSVP count are both open to any signed-in user (see
// api/src/http/handler.ts's requireMember comment).
export function MeetingScheduleSummary({ chapterId }: { chapterId: string }) {
  const [recurrence, setRecurrence] = useState<RecurrenceRule | null | undefined>(undefined);
  const [nextMeeting, setNextMeeting] = useState<Meeting | null | undefined>(undefined);

  useEffect(() => {
    api.getRecurrence(chapterId).then(setRecurrence).catch(() => setRecurrence(null));
    api
      .listMeetings(chapterId)
      .then((meetings) => setNextMeeting(meetings[0] ?? null))
      .catch(() => setNextMeeting(null));
  }, [chapterId]);

  if (recurrence === undefined && nextMeeting === undefined) return null;
  if (!recurrence && !nextMeeting) return null;

  return (
    <div className="muted" style={{ marginTop: 4 }}>
      {recurrence && (
        <div>
          Meets {INTERVAL_LABELS[recurrence.intervalWeeks ?? 1] ?? "every week"} on{" "}
          {WEEKDAYS[recurrence.dayOfWeek]}s at {formatTime12h(recurrence.time)}
        </div>
      )}
      {nextMeeting && (
        <div>
          Next meeting: {formatPillDate(nextMeeting.date)} at {formatTime12h(nextMeeting.time)} &middot;{" "}
          {nextMeeting.rsvpCount} RSVP{nextMeeting.rsvpCount === 1 ? "" : "s"}
        </div>
      )}
    </div>
  );
}
