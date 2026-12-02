import { useEffect } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { signOut } from "../lib/signOut";
import { t } from "../i18n";

// All a suspended account sees in place of every screen but Profile and
// the legal pages (App.tsx, lib/suspension.ts): why, the rules it's
// about, and the two things still open to them - their profile (edit it,
// download their data, delete the account) and signing out. The API
// refuses everything else on its own (handler.ts's SUSPENDED_ALLOWED).
export function Suspended() {
  // Asks again on every visit - the one way a suspension an Admin has
  // since lifted clears without restarting the app (api.getMyProfile).
  useEffect(() => {
    void api.getMyProfile().catch(() => {});
  }, []);

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <h3 style={{ marginTop: 0 }}>{t("suspended.title")}</h3>
        <p>
          {t("suspended.reason")} <Link to="/terms">{t("legal.terms")}</Link>
          {" · "}
          <Link to="/community-guidelines">{t("legal.guidelines")}</Link>
        </p>
        <p className="muted">{t("suspended.whatYouCanDo")}</p>
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 18 }}>
          <Link className="btn" to="/profile">
            {t("nav.yourProfile")}
          </Link>
          <button type="button" className="btn outline" onClick={() => void signOut()}>
            {t("profile.signOut")}
          </button>
        </div>
      </div>
    </div>
  );
}
