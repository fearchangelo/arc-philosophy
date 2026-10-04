import { useEffect, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { Wordmark } from "../components/Wordmark";
import { buildLoginUrl, getIdToken } from "../lib/auth";
import { openSignIn } from "../lib/native";
import { PHONE_SIGNIN_ENABLED } from "../lib/phone-auth";
import { useLockViewport } from "../lib/useLockViewport";

// App Notes' sign-in page: a rotating set of taglines instead of one
// static line - cycled on a plain interval, not tied to any user action.
const TAGLINES = [
  "In-person meetups around the globe.",
  "Bringing philosophy back to its roots.",
  "Share your wisdom and grow with other deep thinkers.",
  "Meet people in-person to discuss ideas that matter.",
];
const TAGLINE_INTERVAL_MS = 4000;

export function Login() {
  const [error, setError] = useState<string | null>(null);
  const [searchParams] = useSearchParams();
  const [taglineIndex, setTaglineIndex] = useState(0);
  useLockViewport();

  useEffect(() => {
    const timer = setInterval(() => {
      setTaglineIndex((i) => (i + 1) % TAGLINES.length);
    }, TAGLINE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);

  if (getIdToken()) return <Navigate to="/" replace />;

  async function handleSignIn() {
    try {
      await openSignIn(await buildLoginUrl());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start sign-in");
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <Wordmark />
        <p style={{ color: "var(--muted)", marginBottom: 28, minHeight: "2.6em" }}>
          {TAGLINES[taglineIndex]}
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
          <Link to="/login/email" className="btn outline">
            Sign in with email
          </Link>
          {PHONE_SIGNIN_ENABLED && (
            <Link to="/login/phone" className="btn outline">
              Sign in with phone number
            </Link>
          )}
        </div>
        {error && <p className="error">{error}</p>}
      </div>
    </div>
  );
}
