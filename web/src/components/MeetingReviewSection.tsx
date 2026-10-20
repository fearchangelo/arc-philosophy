import { useState } from "react";
import { StarRating } from "./StarRating";
import type { MeetingReview } from "../lib/types";
import { t } from "../i18n";

// The review form (+ everyone else's reviews) for one past meeting - shared
// between PastMeetingsPanel.tsx (the chapter page's collapsed list) and
// MeetingDetail.tsx (a single meeting's own page), so the two don't drift.
// Only a member who RSVP'd can rate/comment on a past meeting - a review is
// this app's only attendance signal (see api/src/types.ts's Membership.
// meetingsAttended), so it needs some real signal behind it (imperfect as
// RSVP is - SPEC.md's Meetings section - it's the only per-member one that
// exists). Enforced server-side too (POST .../review); `canReview` just
// lets this component skip straight to the right message instead of a
// failed submit.
export function MeetingReviewSection({
  reviews,
  userId,
  canReview,
  onRate,
  donationUrl,
  hideIneligibleNote,
}: {
  reviews: MeetingReview[];
  userId: string;
  canReview: boolean;
  onRate: (rating: number, comment: string) => Promise<void>;
  /** App Notes: "once an event happens, ask how they enjoyed it, then
   *  offer to donate" - null when the donations flag is off or this
   *  chapter has no Zeffy URL set, in which case nothing renders. */
  donationUrl?: string | null;
  /** Skips the "only members who RSVP'd can review" note (MeetingDetail.tsx's
   *  past-meeting view, which just shows the reviews). */
  hideIneligibleNote?: boolean;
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
      setError(err instanceof Error ? err.message : t("review.couldNotSave"));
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
      {canReview ? (
        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <StarRating value={rating} onChange={setRating} />
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={t("review.placeholder")}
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
            className="btn"
            type="submit"
            disabled={submitting || rating === 0}
            style={{ alignSelf: "flex-start" }}
          >
            {submitting ? t("common.saving") : myReview ? t("review.update") : t("review.submit")}
          </button>
          {error && <p className="error">{error}</p>}
        </form>
      ) : (
        !myReview &&
        !hideIneligibleNote && (
          <p className="muted" style={{ margin: 0 }}>
            {t("review.onlyRsvped")}
          </p>
        )
      )}

      {/* Own review, read-only - only reachable if RSVP status changed
          after submitting (canReview false but myReview still exists);
          the form above already covers the normal editable case. */}
      {!canReview && myReview && (
        <div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <strong>{myReview.userName}</strong>
            <StarRating value={myReview.rating} readOnly />
          </div>
          {myReview.comment && <p style={{ margin: "2px 0 0" }}>{myReview.comment}</p>}
        </div>
      )}

      {myReview && donationUrl && (
        <div style={{ borderTop: "1px solid var(--line)", paddingTop: 14 }}>
          <p style={{ margin: "0 0 8px" }}>{t("review.donatePrompt")}</p>
          <a className="btn outline" href={donationUrl} target="_blank" rel="noreferrer">
            {t("group.donate")}
          </a>
        </div>
      )}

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
