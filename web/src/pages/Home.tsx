import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { decodeClaims, getIdToken, isAdmin as isAdminClaim } from "../lib/auth";
import { flagForCountryName } from "../lib/countryCodes";
import { MeetingLinkRow } from "../components/MeetingLinkRow";
import type { Chapter, Meeting } from "../lib/types";

const MEETINGS_PREVIEW_COUNT = 3;

function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] || displayName;
}

type UpcomingMeeting = Meeting & { chapterName: string };

// The landing screen after login - a personal dashboard of "your stuff"
// (the chapters you've joined and their next meetings), distinct from
// ChapterDirectory.tsx (browsing/discovering chapters across the whole
// network).
export function Home() {
  const token = getIdToken();
  const admin = token ? isAdminClaim(decodeClaims(token)) : false;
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

      {!admin && chapters && chapters.length === 0 && (
        <div className="admin-panel">
          <h3 style={{ marginTop: 0 }}>Get Started</h3>
          <ol
            style={{
              margin: 0,
              paddingLeft: 20,
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <li>
              Set up your profile &mdash; add your name and photo so others recognize you.{" "}
              <Link to="/profile">Go to your profile</Link>
            </li>
            <li>
              Find a group near you and join it. <Link to="/chapters">Find a group</Link>
            </li>
            <li className="muted">
              Once you join, we&rsquo;ll walk you through your first meeting.
            </li>
          </ol>
        </div>
      )}

      <div className="admin-panel">
        <h3>Your groups</h3>
        {!chapters && !error && <p className="loading">Loading&hellip;</p>}
        {chapters && chapters.length === 0 && admin && (
          <>
            <p className="muted">You haven&rsquo;t joined a group yet.</p>
            <Link className="btn" to="/chapters">
              Find a group near you
            </Link>
          </>
        )}
        {chapters && chapters.length === 0 && !admin && (
          <p className="muted">
            You haven&rsquo;t joined a group yet &mdash; see &ldquo;Get Started&rdquo; above.
          </p>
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
            <Link
              className="link-btn"
              to="/chapters"
              style={{ display: "inline-block", marginTop: 12 }}
            >
              View more groups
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
              <MeetingLinkRow
                key={`${m.chapterId}:${m.date}`}
                chapterId={m.chapterId}
                chapterName={m.chapterName}
                date={m.date}
                time={m.time}
                rsvpCount={m.rsvpCount}
              />
            ))}
            {meetings.length > MEETINGS_PREVIEW_COUNT && (
              <li className="stack-row">
                <button className="mute-btn" onClick={() => setMeetingsExpanded((v) => !v)}>
                  {meetingsExpanded
                    ? "Show fewer"
                    : `+${meetings.length - MEETINGS_PREVIEW_COUNT} more…`}
                </button>
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
}
