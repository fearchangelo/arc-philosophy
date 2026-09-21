import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { decodeClaims, getIdToken } from "../lib/auth";
import { StarRating } from "./StarRating";
import type { PastMeeting } from "../lib/types";

// "Thu, Sep 8 2026" - no time, since a past meeting's exact hour isn't
// meaningful after the fact (unlike an upcoming one, where it tells you
// when to show up).
function formatPastDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

// Any chapter member can rate/comment on a past meeting - a review is
// this app's only attendance signal (see api/src/types.ts's Membership.
// meetingsAttended), so this is deliberately self-reported/trust-based
// rather than gated on RSVP (known unreliable - SPEC.md's Meetings
// section) or a Leader's separate attendance check-in.
const PREVIEW_COUNT = 3;

export function PastMeetingsPanel({ chapterId }: { chapterId: string }) {
  const [meetings, setMeetings] = useState<PastMeeting[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Only the 3 most recent are shown up front - this list is unbounded
  // (every past meeting ever held) and was the single biggest contributor
  // to ChapterChat.tsx reading as a long admin dump rather than a page
  // centered on its chat.
  const [expanded, setExpanded] = useState(false);
  const token = getIdToken();
  const userId = token ? decodeClaims(token).sub : "";
  const visible = expanded ? meetings : meetings?.slice(0, PREVIEW_COUNT);

  useEffect(() => {
    api
      .listPastMeetings(chapterId)
      .then(setMeetings)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [chapterId]);

  async function handleRate(date: string, rating: number, comment: string) {
    const review = await api.submitReview(chapterId, date, rating, comment);
    setMeetings(
      (prev) =>
        prev?.map((m) =>
          m.date === date ? { ...m, reviews: [...m.reviews.filter((r) => r.userId !== userId), review] } : m,
        ) ?? null,
    );
  }

  if (!meetings) return null;

  return (
    <div className="admin-panel">
      <h3>Past Meetings ({meetings.length})</h3>
      {error && <p className="error">{error}</p>}
      {meetings.length === 0 && <p className="muted">No past meetings yet.</p>}
      {meetings.length > 0 && (
        <ul className="chapter-list">
          {visible!.map((m) => (
            <PastMeetingRow key={m.date} meeting={m} userId={userId} onRate={handleRate} />
          ))}
          {meetings.length > PREVIEW_COUNT && (
            <li className="stack-row">
              <button className="mute-btn" onClick={() => setExpanded((v) => !v)}>
                {expanded ? "Show fewer" : `+${meetings.length - PREVIEW_COUNT} more…`}
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

function PastMeetingRow({
  meeting,
  userId,
  onRate,
}: {
  meeting: PastMeeting;
  userId: string;
  onRate: (date: string, rating: number, comment: string) => Promise<void>;
}) {
  const myReview = meeting.reviews.find((r) => r.userId === userId);
  const [expanded, setExpanded] = useState(false);
  const [rating, setRating] = useState(myReview?.rating ?? 0);
  const [comment, setComment] = useState(myReview?.comment ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const otherReviews = meeting.reviews.filter((r) => r.userId !== userId);
  const avgRating =
    meeting.reviews.length > 0
      ? meeting.reviews.reduce((sum, r) => sum + r.rating, 0) / meeting.reviews.length
      : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (rating === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      await onRate(meeting.date, rating, comment);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save your review");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <li className="stack-row">
      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <span>
          {formatPastDate(meeting.date)}
          {meeting.topic && <span className="distance"> &mdash; topic: {meeting.topic}</span>}
        </span>
        <span style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <span className="distance">
            {meeting.attendanceCount !== null ? `${meeting.attendanceCount} attended` : "Attendance not reported"}
          </span>
          {avgRating !== null && (
            <span className="distance">
              {avgRating.toFixed(1)}★ ({meeting.reviews.length})
            </span>
          )}
          <button className="mute-btn" onClick={() => setExpanded((v) => !v)}>
            {expanded ? "Hide" : myReview ? "Your review" : "Rate this meeting"}
          </button>
        </span>
      </div>

      {expanded && (
        <div
          style={{
            fontSize: 13,
            background: "var(--paper)",
            border: "1px solid var(--line)",
            borderRadius: "var(--radius-sm)",
            padding: 14,
            display: "flex",
            flexDirection: "column",
            gap: 14,
          }}
        >
          <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <StarRating value={rating} onChange={setRating} />
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Share your thoughts (visible to the whole chapter)"
              rows={2}
              style={{
                padding: "8px 10px",
                border: "1px solid var(--line-strong)",
                borderRadius: "var(--radius-sm)",
                fontFamily: "inherit",
                fontSize: "inherit",
              }}
            />
            <button
              className="btn outline"
              type="submit"
              disabled={submitting || rating === 0}
              style={{ alignSelf: "flex-start" }}
            >
              {submitting ? "Saving…" : myReview ? "Update your review" : "Submit review"}
            </button>
            {error && <p className="error">{error}</p>}
          </form>

          {otherReviews.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {otherReviews.map((r) => (
                <div key={r.userId}>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <strong>{r.userName}</strong>
                    <StarRating value={r.rating} readOnly />
                  </div>
                  {r.comment && <p style={{ margin: "2px 0 0" }}>{r.comment}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </li>
  );
}
