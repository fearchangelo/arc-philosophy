import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../lib/api";
import { UpcomingMeetingsList } from "../components/UpcomingMeetingsList";
import { isFirstEverRsvp } from "../lib/firstRsvp";
import type { Chapter, Meeting } from "../lib/types";

// Step 3 of Home.tsx's "Get Started" checklist ("Join a meeting") - shows
// the group's upcoming meetings and lets a brand-new member RSVP to one,
// using the same pill-date-selector + detail-card layout as the full
// group page (MeetingsPanel.tsx) and the signed-out preview (ChapterChat.tsx),
// via UpcomingMeetingsList - previously this had its own, simpler card-per-
// date layout. Home.tsx's step 3 then shows done and a "you're all set"
// message takes over once this member RSVPs, until that meeting actually
// happens (Home.tsx's `graduated`).
export function OnboardingWelcome() {
  const { chapterId } = useParams<{ chapterId: string }>();
  const navigate = useNavigate();
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [meetings, setMeetings] = useState<Meeting[] | null>(null);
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

  async function refresh() {
    if (!chapterId) return;
    try {
      setMeetings(await api.listMeetings(chapterId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load meetings");
    }
  }

  async function handleRsvp(meeting: Meeting) {
    if (!chapterId) return;
    setError(null);
    try {
      if (meeting.rsvped) {
        await api.cancelRsvp(chapterId, meeting.date);
      } else {
        const firstEver = await isFirstEverRsvp();
        await api.rsvp(chapterId, meeting.date);
        if (firstEver) {
          // First RSVP ever -> back to Home's "Get Started" checklist, which
          // now shows step 3 done (same pattern as ChapterChat.tsx's
          // first-group join).
          navigate("/");
          return;
        }
      }
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update RSVP");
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
        <UpcomingMeetingsList
          meetings={meetings}
          chapterId={chapterId!}
          canModerate={false}
          onRsvp={handleRsvp}
          emptyMessage="No upcoming meetings scheduled yet - check back soon."
        />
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
