import { useEffect, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import {
  consumePostLoginChapter,
  exchangeCodeForTokens,
  getIdToken,
  SIGN_IN_PATH,
} from "../lib/auth";
import { t } from "../i18n";

export function Callback() {
  const [params] = useSearchParams();
  const [status, setStatus] = useState<"pending" | "done" | "no-code" | "error">("pending");
  const [error, setError] = useState<string | null>(null);
  const [redirectTo, setRedirectTo] = useState("/");

  useEffect(() => {
    const code = params.get("code");
    if (!code) {
      // Cognito's Hosted UI /logout redirects back here too (this app has
      // only one registered redirect URI, shared by login and logout) -
      // landing here with no code and no token is what a real sign-out
      // looks like, not a broken login, so this sends the user on to
      // the sign-in screen instead of showing a raw "no code" error. A callback that
      // genuinely lost its `code` mid-login would look identical, but
      // that's not distinguishable from a plain logout bounce-back, and
      // the sign-in screen is the right landing spot either way.
      setStatus("no-code");
      return;
    }
    exchangeCodeForTokens(code)
      .then(async () => {
        const chapterId = consumePostLoginChapter();
        // Only for a genuinely brand-new signup (0 memberships) - see
        // setPostLoginChapter's comment. A returning member who happened
        // to sign back in from a public chapter link still lands on their
        // normal Home dashboard, not back on that one chapter. On a
        // failed memberships check, fails safe to the normal "/" landing
        // rather than guessing.
        if (chapterId) {
          const memberships = await api.getMyMemberships().catch(() => null);
          if (memberships?.length === 0) setRedirectTo(`/chapters/${chapterId}`);
        }
        setStatus("done");
      })
      .catch((err: unknown) => {
        setStatus("error");
        setError(err instanceof Error ? err.message : t("auth.signInFailed"));
      });
    // Runs once per mount - the authorization code is single-use.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (status === "no-code") return <Navigate to={SIGN_IN_PATH} replace />;
  if (status === "done" || getIdToken()) return <Navigate to={redirectTo} replace />;

  return (
    <div className="auth-shell">
      <div className="auth-card">
        {status === "pending" && <p className="muted">{t("auth.signingYouIn")}</p>}
        {status === "error" && <p className="error">{error}</p>}
      </div>
    </div>
  );
}
