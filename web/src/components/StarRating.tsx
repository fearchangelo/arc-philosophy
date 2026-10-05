import { t, tn } from "../i18n";
// Shared between an interactive picker (submitting a review) and a
// read-only display (showing someone else's) - readOnly swaps the
// clickable buttons for plain spans so it's never mistaken for editable.
export function StarRating({
  value,
  onChange,
  readOnly,
}: {
  value: number;
  onChange?: (value: number) => void;
  readOnly?: boolean;
}) {
  return (
    <span className="star-rating" aria-label={t("review.outOfFive", { value })}>
      {[1, 2, 3, 4, 5].map((n) =>
        readOnly ? (
          <span key={n} aria-hidden="true">
            {n <= value ? "★" : "☆"}
          </span>
        ) : (
          <button
            key={n}
            type="button"
            onClick={() => onChange?.(n)}
            aria-label={tn("review.stars", n)}
          >
            {n <= value ? "★" : "☆"}
          </button>
        ),
      )}
    </span>
  );
}
