import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { isMeetingInProgress } from "../lib/timezone";
import { t } from "../i18n";

// A Facilitator's way back into check-in while a meeting runs. At its
// start time a meeting drops off the upcoming lists (the group page's Next
// meeting, the Next meetings screen), so without this the only way back
// to check-in is digging the meeting out of Past meetings. Shows a
// Check-in button for the 2 hours after the start (isMeetingInProgress),
// when the meeting has check-in on. Only this shortcut goes away after
// that: the meeting's own page keeps its Check-in button for good.
export function InProgressCheckIn({
  chapterId,
  timeZone,
  canModerate,
}: {
  chapterId: string;
  timeZone: string;
  canModerate: boolean;
}) {
  const [date, setDate] = useState<string | null>(null);

  useEffect(() => {
    if (!canModerate) return;
    let cancelled = false;
    (async () => {
      // Most recent first: a running meeting is the newest started one.
      const [latest] = await api.listPastMeetings(chapterId, 1);
      if (!latest || !isMeetingInProgress(latest.date, latest.time, timeZone)) return;
      // The meeting route resolves its check-in setting (its own, or the
      // recurrence's) - only read for a meeting that's actually running.
      const meeting = await api.getMeeting(chapterId, latest.date);
      if (!cancelled && meeting.rsvpSettings.checkIn) setDate(latest.date);
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [chapterId, timeZone, canModerate]);

  if (!canModerate || !date) return null;
  return (
    <Link className="btn md-report-btn" to={`/chapters/${chapterId}/meetings/${date}/check-in`}>
      {t("checkIn.title")}
    </Link>
  );
}
