import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { Wordmark } from "../components/Wordmark";
import { buildLoginUrl, getIdToken } from "../lib/auth";

export function Login() {
  const [error, setError] = useState<string | null>(null);

  if (getIdToken()) return <Navigate to="/chapters" replace />;

  async function handleSignIn() {
    try {
      window.location.href = await buildLoginUrl();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start sign-in");
    }
  }

  return (
    <div className="page" style={{ textAlign: "center", paddingTop: 80 }}>
      <div style={{ display: "flex", justifyContent: "center", marginBottom: 40 }}>
        <Wordmark />
      </div>
      <p style={{ color: "var(--muted)", marginBottom: 24 }}>
        In-person meetups around the globe.
      </p>
      <div style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "center" }}>
        <button className="btn" onClick={handleSignIn}>
          Sign in with Google
        </button>
        <Link to="/login/phone" className="btn outline" style={{ width: "auto" }}>
          Sign in with phone number
        </Link>
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
