import { GuidelinesContent, PrivacyContent, TermsContent } from "./LegalContent";
import { t } from "../i18n";

export type LegalDoc = "terms" | "privacy" | "guidelines";

const TITLE_KEY: Record<LegalDoc, "legal.terms" | "legal.privacy" | "legal.guidelines"> = {
  terms: "legal.terms",
  privacy: "legal.privacy",
  guidelines: "legal.guidelines",
};

// Opened from EmailLogin.tsx's sign-up notice ("By creating an account you
// agree to Terms, Privacy, Guidelines") - a closable popup instead of
// navigating away from an in-progress sign-up form, same chrome as
// TopicDetailModal.tsx (header/Close stay outside the scrolling body, so
// Close is reachable no matter how long the text runs). The same text
// also lives at the real /terms, /privacy, /community-guidelines pages
// (LegalPage.tsx) - a privacy policy needs a public URL for app store
// listings, so this can't be the only way to reach it.
export function LegalModal({ doc, onClose }: { doc: LegalDoc; onClose: () => void }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card topic-detail-modal"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="topic-detail-header">
          <h3>{t(TITLE_KEY[doc])}</h3>
          <button className="mute-btn" onClick={onClose} aria-label={t("common.close")}>
            {t("common.close")}
          </button>
        </div>
        <div className="topic-detail-body">
          {doc === "terms" && <TermsContent />}
          {doc === "privacy" && <PrivacyContent />}
          {doc === "guidelines" && <GuidelinesContent />}
        </div>
      </div>
    </div>
  );
}
