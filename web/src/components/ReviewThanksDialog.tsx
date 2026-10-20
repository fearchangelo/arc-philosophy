import { t } from "../i18n";

// Shown right after a member submits a review (MeetingReviewSection.tsx,
// PendingReviewModal.tsx) - App Notes: "once an event happens, ask how
// they enjoyed it, then offer to donate". donationUrl is null when the
// donations flag is off or the group has no donation link, leaving just
// the thank-you.
export function ReviewThanksDialog({
  donationUrl,
  onClose,
}: {
  donationUrl: string | null;
  onClose: () => void;
}) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-label={t("review.submitted")}
        onClick={(e) => e.stopPropagation()}
      >
        <ReviewThanksContent donationUrl={donationUrl} onClose={onClose} />
      </div>
    </div>
  );
}

// The dialog's body on its own, for a popup that's already open
// (PendingReviewModal.tsx swaps its form for this).
export function ReviewThanksContent({
  donationUrl,
  onClose,
}: {
  donationUrl: string | null;
  onClose: () => void;
}) {
  return (
    <>
      <p className="modal-message">{t("review.submitted")}</p>
      {donationUrl && <p className="modal-message">{t("review.donatePrompt")}</p>}
      <div className="modal-actions">
        {donationUrl ? (
          <>
            <button className="btn outline" type="button" onClick={onClose}>
              {t("common.close")}
            </button>
            <a className="btn" href={donationUrl} target="_blank" rel="noreferrer">
              {t("group.donate")}
            </a>
          </>
        ) : (
          <button className="btn" type="button" onClick={onClose}>
            {t("common.close")}
          </button>
        )}
      </div>
    </>
  );
}
