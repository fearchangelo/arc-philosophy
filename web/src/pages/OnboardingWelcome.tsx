import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../lib/api";
import { formatMeetingDate, formatTime12h } from "../lib/formatMeeting";
import type { Chapter, Meeting } from "../lib/types";

// Landing spot right after a Member's very first-ever "Join Group" click
// (ChapterChat.tsx's handleJoin) - the third step of the new-user flow
// (Setup profile -> Find a group -> this), so someone who just joined
// their first group sees a clear "here's what's next" instead of
// dropping straight into an unfamiliar chat log. Reachable again later
// via its URL, but nothing links back to it after this first visit.
export function OnboardingWelcome() {
  const { chapterId } = useParams<{ chapterId: string }>();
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
      setNextMeeting({ ...nextMeeting, rsvped: true, rsvpCount: nextMeeting.rsvpCount + 1 });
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
