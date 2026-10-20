import { useState } from "react";
import { api } from "../lib/api";
import { flagForCountryName } from "../lib/countryCodes";
import { formatMeetingDate, formatTime12h } from "../lib/formatMeeting";
import { StarRating } from "./StarRating";
import type { PendingReview } from "../lib/types";
import { ReviewThanksContent } from "./ReviewThanksDialog";
import { useFeatureFlags } from "../lib/useFeatureFlags";
import { t } from "../i18n";

// Home.tsx's "Pending reviews" Review button - the same review
// MeetingReviewSection.tsx submits from a meeting's own page, stripped to
// just the form: the meeting's group photo (if its Facilitator uploaded
// one), a star rating and an optional comment.
export function PendingReviewModal({
  review,
  onClose,
  onSubmitted,
}: {
  review: PendingReview;
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const flag = flagForCountryName(review.country);
  const flags = useFeatureFlags();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (rating === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.submitReview(review.chapterId, review.date, rating, comment);
      setSubmitted(true);
      onSubmitted();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("review.couldNotSave"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-label={t("review.submit")}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 style={{ margin: "0 0 4px" }}>
          {flag ? `${flag} ` : ""}
          {review.chapterName}
        </h3>
        <p className="hint" style={{ margin: "0 0 18px" }}>
          {formatMeetingDate(review.date)} &middot; {formatTime12h(review.time)}
        </p>

        {submitted ? (
          <ReviewThanksContent
            donationUrl={flags.donations ? (review.donationUrl ?? null) : null}
            onClose={onClose}
          />
        ) : (
          <form className="form-grid" onSubmit={handleSubmit}>
            {review.photoUrl && (
              <img
                src={review.photoUrl}
                alt={t("meeting.groupPhotoAlt")}
                style={{ width: "100%", borderRadius: "var(--radius-sm)" }}
              />
            )}
            <div className="form-field">
              {t("review.rating")}
              <StarRating value={rating} onChange={setRating} />
            </div>
            <label>
              {t("review.thoughts")}
              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder={t("review.placeholder")}
                rows={3}
                style={{ fontFamily: "inherit", fontSize: "inherit", resize: "vertical" }}
              />
            </label>
            {error && <p className="error">{error}</p>}
            <div className="modal-actions">
              <button className="btn outline" type="button" onClick={onClose}>
                {t("common.cancel")}
              </button>
              <button className="btn" type="submit" disabled={submitting || rating === 0}>
                {submitting ? t("common.saving") : t("review.submit")}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
