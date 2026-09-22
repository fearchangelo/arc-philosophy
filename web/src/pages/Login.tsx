import { useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { Wordmark } from "../components/Wordmark";
import { buildLoginUrl, getIdToken } from "../lib/auth";
import { useLockViewport } from "../lib/useLockViewport";

export function Login() {
  const [error, setError] = useState<string | null>(null);
  const [searchParams] = useSearchParams();
  useLockViewport();

  if (getIdToken()) return <Navigate to="/" replace />;

  async function handleSignIn() {
    try {
      window.location.href = await buildLoginUrl();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start sign-in");
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <Wordmark />
        <p style={{ color: "var(--muted)", marginBottom: 28 }}>
          In-person meetups around the globe.
        </p>
        {searchParams.get("expired") === "1" && (
          <p className="error" style={{ marginBottom: 16 }}>
            Your session expired. Please sign in again.
          </p>
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <button className="btn" onClick={handleSignIn}>
            Sign in with Google
          </button>
          <Link to="/login/phone" className="btn outline">
            Sign in with phone number
          </Link>
        </div>
        {error && <p className="error">{error}</p>}
      </div>
    </div>
  );
}
