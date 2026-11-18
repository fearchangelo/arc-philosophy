import { useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { AppleSignInButton } from "../components/AppleSignInButton";
import { RotatingTagline } from "../components/RotatingTagline";
import { Wordmark } from "../components/Wordmark";
import { buildLoginUrl, getIdToken } from "../lib/auth";
import { openSignIn } from "../lib/native";
import { PHONE_SIGNIN_ENABLED } from "../lib/phone-auth";
import { useLockViewport } from "../lib/useLockViewport";
import { t } from "../i18n";

export function Login() {
  const [error, setError] = useState<string | null>(null);
  const [searchParams] = useSearchParams();
  useLockViewport();

  if (getIdToken()) return <Navigate to="/" replace />;

  async function handleSignIn() {
    try {
      await openSignIn(await buildLoginUrl());
    } catch (err) {
      setError(err instanceof Error ? err.message : t("auth.couldNotStartSignIn"));
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <Wordmark />
        <RotatingTagline />
        {searchParams.get("expired") === "1" && (
          <p className="error" style={{ marginBottom: 16 }}>
            {t("auth.sessionExpired")}
          </p>
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <button className="btn" onClick={handleSignIn}>
            {t("auth.signInWithGoogle")}
          </button>
          <AppleSignInButton onError={setError} />
          <Link to="/login/email" className="btn outline">
            {t("auth.signInWithEmail")}
          </Link>
          {/* Phone sign-in is DISABLED for now - see lib/phone-auth.ts. */}
          {PHONE_SIGNIN_ENABLED && (
            <Link to="/login/phone" className="btn outline">
              {t("auth.signInWithPhone")}
            </Link>
          )}
        </div>
        {error && <p className="error">{error}</p>}
      </div>
    </div>
  );
}
