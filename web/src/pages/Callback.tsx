import { useEffect, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { exchangeCodeForTokens, getIdToken } from "../lib/auth";

export function Callback() {
  const [params] = useSearchParams();
  const [status, setStatus] = useState<"pending" | "done" | "error">("pending");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const code = params.get("code");
    if (!code) {
      setStatus("error");
      setError("No authorization code in callback URL");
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
