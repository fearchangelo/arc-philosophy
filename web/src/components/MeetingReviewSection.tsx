import { useState } from "react";
import { StarRating } from "./StarRating";
import type { MeetingReview } from "../lib/types";

// The review form (+ everyone else's reviews) for one past meeting - shared
// between PastMeetingsPanel.tsx (the chapter page's collapsed list) and
// MeetingDetail.tsx (a single meeting's own page), so the two don't drift.
// Any chapter member can rate/comment on a past meeting - a review is this
// app's only attendance signal (see api/src/types.ts's Membership.
// meetingsAttended), so this is deliberately self-reported/trust-based
// rather than gated on RSVP (known unreliable - SPEC.md's Meetings
// section) or a Leader's separate attendance check-in.
export function MeetingReviewSection({
  reviews,
  userId,
  onRate,
}: {
  reviews: MeetingReview[];
  userId: string;
  onRate: (rating: number, comment: string) => Promise<void>;
}) {
  const myReview = reviews.find((r) => r.userId === userId);
  const otherReviews = reviews.filter((r) => r.userId !== userId);
  const [rating, setRating] = useState(myReview?.rating ?? 0);
  const [comment, setComment] = useState(myReview?.comment ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (rating === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      await onRate(rating, comment);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save your review");
    } finally {
      setSubmitting(false);
    }
  }

  return (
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
  );
}
