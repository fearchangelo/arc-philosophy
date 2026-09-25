import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../lib/api";
import { formatMeetingDate, formatTime12h } from "../lib/formatMeeting";
import type { Chapter, Meeting } from "../lib/types";

// Step 3 of Home.tsx's "Get Started" checklist ("Join a meeting") - shows
// the group's upcoming meetings and lets a brand-new member RSVP to one,
// then sends them straight back to Home, where step 3 now shows done and
// a "you're all set" message with a Meetup Guide link takes over until
// that meeting actually happens (Home.tsx's `graduated`).
export function OnboardingWelcome() {
  const { chapterId } = useParams<{ chapterId: string }>();
  const navigate = useNavigate();
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [meetings, setMeetings] = useState<Meeting[] | null>(null);
  const [rsvpingDate, setRsvpingDate] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!chapterId) return;
    api
      .getChapter(chapterId)
      .then(setChapter)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
    api
      .listMeetings(chapterId)
      .then(setMeetings)
      .catch(() => setMeetings([]));
  }, [chapterId]);

  async function handleRsvp(date: string) {
    if (!chapterId) return;
    setRsvpingDate(date);
    setError(null);
    try {
      await api.rsvp(chapterId, date);
      navigate("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not RSVP");
      setRsvpingDate(null);
    }
  }

  if (!chapter) {
    return (
      <div className="page">
        {error ? <p className="error">{error}</p> : <p className="loading">Loading&hellip;</p>}
      </div>
    );
  }

  return (
    <div className="page">
      <h2>You&rsquo;re in! 🎉</h2>
      <p className="hint" style={{ marginTop: -8 }}>
        Welcome to {chapter.name}.
      </p>

      <div className="admin-panel">
        <h3 style={{ marginTop: 0 }}>Upcoming Meetings</h3>
        {!meetings && <p className="loading">Loading&hellip;</p>}
        {meetings && meetings.length === 0 && (
          <p className="muted">No upcoming meetings scheduled yet - check back soon.</p>
        )}
        {meetings && meetings.length > 0 && (
          <ul className="chapter-list">
            {meetings.map((m) => (
              <li key={m.date} className="stack-row">
                <div className="meeting-row-header">
                  <span>
                    <strong>{formatMeetingDate(m.date)}</strong> at {formatTime12h(m.time)}
                  </span>
                  {m.rsvped ? (
                    <span className="hint">You&rsquo;re attending - see you there!</span>
                  ) : (
                    <button
                      className="btn"
                      onClick={() => handleRsvp(m.date)}
                      disabled={rsvpingDate !== null}
                    >
                      {rsvpingDate === m.date ? "Attending…" : "Attend"}
                    </button>
                  )}
                </div>
                <span className="muted">{m.address}</span>
                <Link className="link-btn" to={`/chapters/${chapterId}/meetings/${m.date}`}>
                  View meeting details
                </Link>
              </li>
            ))}
          </ul>
        )}
        {error && <p className="error">{error}</p>}
      </div>

      <div className="admin-panel">
        <h3 style={{ marginTop: 0 }}>Not sure what to expect?</h3>
        <p style={{ margin: "0 0 12px" }}>
          Read the Meetup Guide for how a meetup runs, what to expect, and our discussion
          guidelines.
        </p>
        <Link className="btn outline" to="/guide">
          Read the Meetup Guide
        </Link>
      </div>

      <Link className="btn" to={`/chapters/${chapterId}`}>
        Continue to {chapter.name}
      </Link>
    </div>
  );
}
