import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../lib/api";
import { formatMeetingDate, formatTime12h } from "../lib/formatMeeting";
import type { Chapter, Meeting } from "../lib/types";

// Step 3 of Home.tsx's "Get Started" checklist ("Join a meeting") - shows
// the group's next meeting and lets a brand-new member RSVP to it, then
// sends them straight back to Home, where step 3 now shows done and a
// "you're all set" message with a Meetup Guide link takes over until
// that meeting actually happens (Home.tsx's `graduated`).
export function OnboardingWelcome() {
  const { chapterId } = useParams<{ chapterId: string }>();
  const navigate = useNavigate();
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [nextMeeting, setNextMeeting] = useState<Meeting | null>(null);
  const [rsvpBusy, setRsvpBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!chapterId) return;
    api
      .getChapter(chapterId)
      .then(setChapter)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
    api
      .listMeetings(chapterId)
      .then((list) => setNextMeeting(list[0] ?? null))
      .catch(() => {});
  }, [chapterId]);

  async function handleRsvp() {
    if (!chapterId || !nextMeeting) return;
    setRsvpBusy(true);
    setError(null);
    try {
      await api.rsvp(chapterId, nextMeeting.date);
      navigate("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not RSVP");
    } finally {
      setRsvpBusy(false);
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
        <h3 style={{ marginTop: 0 }}>Your first meeting</h3>
        {!nextMeeting && (
          <p className="muted">No upcoming meetings scheduled yet - check back soon.</p>
        )}
        {nextMeeting && (
          <>
            <p style={{ margin: "0 0 12px" }}>
              <strong>{formatMeetingDate(nextMeeting.date)}</strong> at{" "}
              {formatTime12h(nextMeeting.time)}
              <br />
              <span className="muted">{nextMeeting.address}</span>
            </p>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              {nextMeeting.rsvped ? (
                <span className="hint">You&rsquo;re RSVP&rsquo;d - see you there!</span>
              ) : (
                <button className="btn" onClick={handleRsvp} disabled={rsvpBusy}>
                  {rsvpBusy ? "RSVPing…" : "RSVP to this meeting"}
                </button>
              )}
              <Link
                className="btn outline"
                to={`/chapters/${chapterId}/meetings/${nextMeeting.date}`}
              >
                View meeting details
              </Link>
            </div>
          </>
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
