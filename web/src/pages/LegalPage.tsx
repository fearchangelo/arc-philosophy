import { GuidelinesContent, PrivacyContent, TermsContent } from "../components/LegalContent";
import type { LegalDoc } from "../components/LegalModal";

// The real, linkable /terms, /privacy, /community-guidelines pages -
// Google Play and the App Store both require a public privacy policy
// URL, so this can't be popup-only. Same content as LegalModal.tsx's
// closable popup (EmailLogin.tsx's sign-up notice), one copy shared
// between the two so they can't drift apart.
export function LegalPage({ doc, title }: { doc: LegalDoc; title: string }) {
  return (
    <div className="page">
      <h2>{title}</h2>
      <div className="admin-panel">
        {doc === "terms" && <TermsContent />}
        {doc === "privacy" && <PrivacyContent />}
        {doc === "guidelines" && <GuidelinesContent />}
      </div>
    </div>
  );
}
