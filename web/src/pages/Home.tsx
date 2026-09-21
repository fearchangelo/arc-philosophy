import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { flagForCountryName } from "../lib/countryCodes";
import type { Chapter, Meeting } from "../lib/types";

const MEETINGS_PREVIEW_COUNT = 3;

function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] || displayName;
}

function formatMeetingDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

// Meeting.time is a plain "HH:MM" (24h) string, in the chapter's own
// timezone - this is a display-only conversion to 12h, not a timezone
// conversion (same as MeetingsPanel.tsx's formatTime12h).
function formatTime12h(time: string): string {
  const [h, m] = time.split(":").map(Number);
  const period = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${period}`;
}

type UpcomingMeeting = Meeting & { chapterName: string };

// The landing screen after login - a personal dashboard of "your stuff"
// (the chapters you've joined and their next meetings), distinct from
// ChapterDirectory.tsx (browsing/discovering chapters across the whole
// network).
export function Home() {
  const [greetingName, setGreetingName] = useState<string | null>(null);
  const [chapters, setChapters] = useState<Chapter[] | null>(null);
  const [meetings, setMeetings] = useState<UpcomingMeeting[] | null>(null);
  const [meetingsExpanded, setMeetingsExpanded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getMyProfile()
      .then((p) => setGreetingName(firstName(p.displayName)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    api
      .getMyMemberships()
      .then(async (chapterIds) => {
        const [chapterResults, meetingResults] = await Promise.all([
          Promise.all(chapterIds.map((id) => api.getChapter(id))),
          Promise.all(chapterIds.map((id) => api.listMeetings(id))),
        ]);

        setChapters(chapterResults);

        const chapterNameById = new Map(chapterResults.map((c) => [c.id, c.name]));
        const merged = meetingResults
          .flat()
          .map((m) => ({ ...m, chapterName: chapterNameById.get(m.chapterId) ?? "" }))
          .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
        setMeetings(merged);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  const visibleMeetings = meetingsExpanded ? meetings : meetings?.slice(0, MEETINGS_PREVIEW_COUNT);

  return (
    <div className="page">
      <h2>Hello{greetingName ? `, ${greetingName}` : ""}!</h2>
      {error && <p className="error">{error}</p>}

      <div className="admin-panel">
        <h3>Your chapters</h3>
        {!chapters && !error && <p className="loading">Loading&hellip;</p>}
        {chapters && chapters.length === 0 && (
          <>
            <p className="muted">You haven&rsquo;t joined a chapter yet.</p>
            <Link className="btn" to="/chapters">
              Find a chapter near you
            </Link>
          </>
        )}
        {chapters && chapters.length > 0 && (
          <>
            <ul className="chapter-list">
              {chapters.map((chapter) => {
                const flag = flagForCountryName(chapter.country);
                return (
                  <li key={chapter.id} className="link-row">
                    <Link to={`/chapters/${chapter.id}`}>
                      {flag ? `${flag} ` : ""}
                      {chapter.name}
                    </Link>
                    <span className="distance">{chapter.city}</span>
                  </li>
                );
              })}
            </ul>
            <Link className="link-btn" to="/chapters" style={{ display: "inline-block", marginTop: 12 }}>
              View more chapters
            </Link>
          </>
        )}
      </div>

      <div className="admin-panel">
        <h3>Your upcoming meetings</h3>
        {!meetings && !error && <p className="loading">Loading&hellip;</p>}
        {meetings && meetings.length === 0 && <p className="muted">No upcoming meetings.</p>}
        {meetings && meetings.length > 0 && (
          <ul className="chapter-list">
            {visibleMeetings!.map((m) => (
              <li key={`${m.chapterId}:${m.date}`} className="link-row">
                <Link to={`/chapters/${m.chapterId}/meetings/${m.date}`}>{m.chapterName}</Link>
                <span className="distance">
                  {formatMeetingDate(m.date)} &middot; {formatTime12h(m.time)} &middot; {m.rsvpCount} RSVP
                  {m.rsvpCount === 1 ? "" : "s"}
                </span>
              </li>
            ))}
            {meetings.length > MEETINGS_PREVIEW_COUNT && (
              <li className="stack-row">
                <button className="mute-btn" onClick={() => setMeetingsExpanded((v) => !v)}>
                  {meetingsExpanded ? "Show fewer" : `+${meetings.length - MEETINGS_PREVIEW_COUNT} more…`}
                </button>
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
}
