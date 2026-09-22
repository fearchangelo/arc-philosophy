import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../lib/api";
import { decodeClaims, getIdToken } from "../lib/auth";
import { GoogleMapsLink } from "../components/GoogleMapsLink";
import { MeetingReviewSection } from "../components/MeetingReviewSection";
import { formatTime12h } from "../lib/formatMeeting";
import type { Chapter, MeetingWithReviews, TopicCatalogEntry } from "../lib/types";

function formatFullDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

// A single meeting's own page - date/time/location/topic in full (the
// detail MeetingsPanel.tsx's card used to hide behind a "Show topic &
// details" toggle, now removed there in favor of linking here), a
// Join/Leave RSVP action while the meeting is upcoming, and the
// rate-and-review flow once it's past. Reachable from any meeting link
// (Home.tsx's upcoming-meetings list, etc.) - `date` is the YYYY-MM-DD
// route param, matching how meetings/repo.ts keys them.
export function MeetingDetail() {
  const { chapterId, date } = useParams<{ chapterId: string; date: string }>();
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [meeting, setMeeting] = useState<MeetingWithReviews | null>(null);
  const [topicsByName, setTopicsByName] = useState<Map<string, TopicCatalogEntry>>(new Map());
  const [rsvpBusy, setRsvpBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const token = getIdToken();
  const userId = token ? decodeClaims(token).sub : "";

  async function refresh() {
    if (!chapterId || !date) return;
    try {
      setMeeting(await api.getMeeting(chapterId, date));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load this meeting");
    }
  }

  useEffect(() => {
    if (!chapterId) return;
    api
      .getChapter(chapterId)
      .then(setChapter)
      .catch(() => {});
  }, [chapterId]);

  useEffect(() => {
    refresh();
  }, [chapterId, date]);

  useEffect(() => {
    api
      .listTopicCatalog()
      .then((catalog) =>
        setTopicsByName(new Map(catalog.map((t) => [t.name.trim().toLowerCase(), t]))),
      )
      .catch(() => {});
  }, []);

  async function handleToggleRsvp() {
    if (!chapterId || !date || !meeting) return;
    setRsvpBusy(true);
    setError(null);
    try {
      if (meeting.rsvped) await api.cancelRsvp(chapterId, date);
      else await api.rsvp(chapterId, date);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update your RSVP");
    } finally {
      setRsvpBusy(false);
    }
  }

  async function handleRate(rating: number, comment: string) {
    if (!chapterId || !date) return;
    const review = await api.submitReview(chapterId, date, rating, comment);
    setMeeting((prev) =>
      prev
        ? { ...prev, reviews: [...prev.reviews.filter((r) => r.userId !== userId), review] }
        : prev,
    );
  }

  if (!meeting) {
    return (
      <div className="page">
        {error ? <p className="error">{error}</p> : <p className="loading">Loading&hellip;</p>}
      </div>
    );
  }

  const isPast = meeting.date < new Date().toISOString().slice(0, 10);
  const topicName = meeting.materialized ? meeting.topic : null;
  const topic = topicName ? topicsByName.get(topicName.trim().toLowerCase()) : undefined;

  return (
    <div className="page">
      {chapterId && (
        <Link
          className="link-btn"
          to={`/chapters/${chapterId}`}
          style={{ display: "inline-block", marginBottom: 16 }}
        >
          &larr; {chapter?.name ?? "Back to chapter"}
        </Link>
      )}

      <h2>{formatFullDate(meeting.date)}</h2>
      <p className="muted">
        {formatTime12h(meeting.time)} &middot; {meeting.rsvpCount} RSVP
        {meeting.rsvpCount === 1 ? "" : "s"}
      </p>

      <div className="location-card">
        <div className="location-map">
          <iframe
            title={`Map for ${meeting.address}`}
            src={`https://www.google.com/maps?q=${encodeURIComponent(meeting.address)}&output=embed`}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>
        <div className="location-info">
          <strong>{meeting.address}</strong>
          <GoogleMapsLink address={meeting.address} />
          {chapter?.meetingInstructions && (
            <p className="hint" style={{ whiteSpace: "pre-line", margin: "4px 0 0" }}>
              {chapter.meetingInstructions}
            </p>
          )}
          {meeting.instructions && (
            <p className="hint" style={{ whiteSpace: "pre-line", margin: "4px 0 0" }}>
              {meeting.instructions}
            </p>
          )}
        </div>
      </div>

      <div className="admin-panel">
        <h3>Topic</h3>
        <p>{topicName ?? "TBD"}</p>
        {topic?.imageUrl && (
          <img
            src={topic.imageUrl}
            alt=""
            style={{
              maxWidth: 280,
              borderRadius: "var(--radius-sm)",
              display: "block",
              marginBottom: 10,
            }}
          />
        )}
        {topic?.description && <p>{topic.description}</p>}
        {topic?.jumpOffQuestions && (
          <div>
            <strong>Jump-Off Questions</strong>
            <p style={{ whiteSpace: "pre-line", margin: "4px 0 0" }}>{topic.jumpOffQuestions}</p>
          </div>
        )}
      </div>

      {!isPast && (
        <button className="btn" onClick={handleToggleRsvp} disabled={rsvpBusy}>
          {meeting.rsvped ? "Leave" : "Join"}
        </button>
      )}

      {isPast && (
        <div className="admin-panel">
          <h3>Rate &amp; Review</h3>
          <p className="muted" style={{ marginTop: 0 }}>
            {meeting.materialized && meeting.attendanceCount !== null
              ? `${meeting.attendanceCount} attended`
              : "Attendance not reported"}
          </p>
          {meeting.materialized && meeting.photoUrl && (
            <img
              src={meeting.photoUrl}
              alt="Meeting group photo"
              style={{
                maxWidth: "100%",
                display: "block",
                marginBottom: 14,
                borderRadius: "var(--radius-md)",
              }}
            />
          )}
          <MeetingReviewSection reviews={meeting.reviews} userId={userId} onRate={handleRate} />
        </div>
      )}

      {error && <p className="error">{error}</p>}
    </div>
  );
}
