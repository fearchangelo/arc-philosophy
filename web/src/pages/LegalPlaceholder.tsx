import { t } from "../i18n";
// Placeholder for the Terms of Service, Privacy Policy and Community
// Guidelines linked from EmailLogin.tsx's sign-up notice - the real text
// doesn't exist yet.
export function LegalPlaceholder({ title }: { title: string }) {
  return (
    <div className="page">
      <h1>{title}</h1>
      <p className="hint">{t("legal.comingSoon")}</p>
    </div>
  );
}
