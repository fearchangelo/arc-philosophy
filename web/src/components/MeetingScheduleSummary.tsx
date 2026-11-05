import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { Meeting, RecurrenceRule } from "../lib/types";
import { formatTime12h, weekdayName } from "../lib/formatMeeting";
import { locale, t } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

const INTERVAL_KEYS = {
  1: "schedule.weekly",
  2: "schedule.biweekly",
  4: "schedule.monthly",
} as const;

function formatPillDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(locale(), {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

// Shown to existing members, a signed-in non-member previewing the
// chapter, and a fully signed-out visitor alike - a chapter's recurring
// schedule and its next meeting's RSVP count are both fully public (see
// infra/lib/constructs/api.ts's publicRoutes).
export function MeetingScheduleSummary({
  chapterId,
  onNextMeeting,
  scheduleOnly = false,
}: {
  chapterId: string;
  /** Just "Meets every Thursday at 6:30 PM", no next-meeting line (the
   *  group page shows its next meeting as a card). */
  scheduleOnly?: boolean;
  /** The next meeting's date (or null) once known - ChapterChat.tsx links
   *  the whole schedule row to it. */
  onNextMeeting?: (date: string | null) => void;
}) {
  const [recurrence, setRecurrence] = useState<RecurrenceRule | null | undefined>(undefined);
  const [nextMeeting, setNextMeeting] = useState<Meeting | null | undefined>(undefined);

  usePageLoading(recurrence === undefined || nextMeeting === undefined);
  useEffect(() => {
    api
      .getRecurrence(chapterId)
      .then(setRecurrence)
      .catch(() => setRecurrence(null));
    api
      .listMeetings(chapterId)
      .then((meetings) => {
        setNextMeeting(meetings[0] ?? null);
        onNextMeeting?.(meetings[0]?.date ?? null);
      })
      .catch(() => setNextMeeting(null));
    // onNextMeeting is a state setter from the parent - stable, and a
    // parent passing a fresh function each render mustn't refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapterId]);

  if (recurrence === undefined && nextMeeting === undefined) return null;
  if (!recurrence && !nextMeeting) return null;

  return (
    <div
      className={scheduleOnly ? undefined : "muted"}
      style={scheduleOnly ? undefined : { marginTop: 4 }}
    >
      {recurrence && (
        <div>
          {recurrence.alternateDayOfWeek != null
            ? t("schedule.alternating", {
                day: weekdayName(recurrence.dayOfWeek),
                day2: weekdayName(recurrence.alternateDayOfWeek),
                time: formatTime12h(recurrence.time),
              })
            : t(
                INTERVAL_KEYS[(recurrence.intervalWeeks ?? 1) as keyof typeof INTERVAL_KEYS] ??
                  "schedule.weekly",
                { day: weekdayName(recurrence.dayOfWeek), time: formatTime12h(recurrence.time) },
              )}
        </div>
      )}
      {nextMeeting && !scheduleOnly && (
        <div>
          {t("schedule.nextMeeting", {
            date: formatPillDate(nextMeeting.date),
            time: formatTime12h(nextMeeting.time),
          })}
        </div>
      )}
    </div>
  );
}
