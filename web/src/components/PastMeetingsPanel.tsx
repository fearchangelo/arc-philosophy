import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import type { PastMeeting } from "../lib/types";
import { locale, t } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

// "Thu, Sep 8 2026" - no time, since a past meeting's exact hour isn't
// meaningful after the fact (unlike an upcoming one, where it tells you
// when to show up).
function formatPastDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(locale(), {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

// Only the 3 most recent are shown up front - this list is unbounded
// (every past meeting ever held) and was the single biggest contributor
// to ChapterChat.tsx reading as a long admin dump rather than a page
// centered on its chat.
const PREVIEW_COUNT = 3;

// Each row links out to MeetingDetail.tsx (attendance, group photo, and
// the full rate/review flow all live there now) rather than duplicating
// that inline - same pattern as MeetingLinkRow.tsx for upcoming meetings.
export function PastMeetingsPanel({ chapterId }: { chapterId: string }) {
  const [meetings, setMeetings] = useState<PastMeeting[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? meetings : meetings?.slice(0, PREVIEW_COUNT);

  usePageLoading(!meetings && !error);
  useEffect(() => {
    api
      .listPastMeetings(chapterId)
      .then(setMeetings)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [chapterId]);

  if (!meetings) return null;

  return (
    <div className="admin-panel">
      <h3>{t("pastMeetings.titleCount", { count: meetings.length })}</h3>
      {error && <p className="error">{error}</p>}
      {meetings.length === 0 && <p className="muted">{t("pastMeetings.none")}</p>}
      {meetings.length > 0 && (
        <ul className="chapter-list">
          {visible!.map((m) => (
            <PastMeetingRow key={m.date} chapterId={chapterId} meeting={m} />
          ))}
          {meetings.length > PREVIEW_COUNT && (
            <li className="stack-row">
              <button className="text-btn" onClick={() => setExpanded((v) => !v)}>
                {expanded
                  ? t("common.showFewer")
                  : t("common.nMore", { count: meetings.length - PREVIEW_COUNT })}
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

function PastMeetingRow({ chapterId, meeting }: { chapterId: string; meeting: PastMeeting }) {
  const avgRating =
    meeting.reviews.length > 0
      ? meeting.reviews.reduce((sum, r) => sum + r.rating, 0) / meeting.reviews.length
      : null;

  // Always the same two lines - the date, then attendance · rating ·
  // topic - so every row looks alike whatever it has to say.
  const details = [
    meeting.attendanceCount !== null
      ? t("meeting.attended", { count: meeting.attendanceCount })
      : t("meeting.attendanceNotReported"),
    avgRating !== null ? `${avgRating.toFixed(1)}★ (${meeting.reviews.length})` : null,
    meeting.topic ? t("pastMeetings.topic", { topic: meeting.topic }) : null,
  ].filter(Boolean);

  return (
    <li className="link-row stacked">
      <Link to={`/chapters/${chapterId}/meetings/${meeting.date}`}>
        {formatPastDate(meeting.date)}
      </Link>
      <span className="distance">{details.join(" · ")}</span>
    </li>
  );
}
