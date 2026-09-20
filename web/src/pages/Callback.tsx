import { useEffect, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { exchangeCodeForTokens, getIdToken } from "../lib/auth";

export function Callback() {
  const [params] = useSearchParams();
  const [status, setStatus] = useState<"pending" | "done" | "no-code" | "error">("pending");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const code = params.get("code");
    if (!code) {
      // Cognito's Hosted UI /logout redirects back here too (this app has
      // only one registered redirect URI, shared by login and logout) -
      // landing here with no code and no token is what a real sign-out
      // looks like, not a broken login, so this sends the user on to
      // /login instead of showing a raw "no code" error. A callback that
      // genuinely lost its `code` mid-login would look identical, but
      // that's not distinguishable from a plain logout bounce-back, and
      // /login is the right landing spot either way.
      setStatus("no-code");
      return;
    }
    exchangeCodeForTokens(code)
      .then(() => setStatus("done"))
      .catch((err: unknown) => {
        setStatus("error");
        setError(err instanceof Error ? err.message : "Sign-in failed");
      });
    // Runs once per mount - the authorization code is single-use.
  }, []);

  if (status === "no-code") return <Navigate to="/login" replace />;
  if (status === "done" || getIdToken()) return <Navigate to="/chapters" replace />;

  return (
    <div className="auth-shell">
      <div className="auth-card">
        {status === "pending" && <p style={{ color: "var(--muted)" }}>Signing you in&hellip;</p>}
        {status === "error" && <p className="error">{error}</p>}
      </div>
    </div>
  );
}
