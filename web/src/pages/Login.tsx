import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { Wordmark } from "../components/Wordmark";
import { buildLoginUrl, getIdToken } from "../lib/auth";
import { useLockViewport } from "../lib/useLockViewport";

export function Login() {
  const [error, setError] = useState<string | null>(null);
  useLockViewport();

  if (getIdToken()) return <Navigate to="/chapters" replace />;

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
        <p style={{ color: "var(--muted)", marginBottom: 28 }}>In-person meetups around the globe.</p>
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
