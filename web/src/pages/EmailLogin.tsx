import { useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { RotatingTagline } from "../components/RotatingTagline";
import { Wordmark } from "../components/Wordmark";
import { buildLoginUrl, getIdToken, navigateAfterSignIn } from "../lib/auth";
import {
  confirmForgotPassword,
  confirmSignUp,
  forgotPassword,
  resendConfirmationCode,
  signIn,
  signUp,
} from "../lib/email-auth";
import { openSignIn } from "../lib/native";
import { useLockViewport } from "../lib/useLockViewport";

type Mode =
  | { name: "signin" }
  | { name: "signup" }
  | { name: "confirm"; email: string; password: string }
  | { name: "forgot" }
  | { name: "reset"; email: string };

// Email + password sign-in (App Notes: "Google sign-in and email
// sign-in") - a fully in-app form talking to Cognito's own unauthenticated
// APIs (email-auth.ts), same pattern as PhoneLogin.tsx's CUSTOM_AUTH flow,
// rather than a redirect through Cognito's generic Hosted UI page (which
// stays Google-only - see auth.ts's buildLoginUrl). This is also the
// signed-out landing screen (auth.ts's SIGN_IN_PATH), so Google sign-in
// sits under the form too.
export function EmailLogin() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  useLockViewport();
  const [mode, setMode] = useState<Mode>({ name: "signin" });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (getIdToken()) return <Navigate to="/" replace />;

  function resetMessages() {
    setError(null);
    setInfo(null);
  }

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    resetMessages();
    try {
      await signIn(email, password);
      await navigateAfterSignIn(navigate);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Sign-in failed";
      // A confirmed-but-never-verified account (they closed the tab after
      // signing up, or the code expired) - send them back to the same
      // confirm step instead of a dead-end error.
      if (message.includes("UserNotConfirmedException")) {
        setMode({ name: "confirm", email, password });
      } else {
        setError("Incorrect email or password.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSignUp(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirmPassword) {
      setError("Passwords don't match.");
      return;
    }
    setSubmitting(true);
    resetMessages();
    try {
      await signUp(email, password);
      setMode({ name: "confirm", email, password });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create your account");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (mode.name !== "confirm") return;
    setSubmitting(true);
    resetMessages();
    try {
      await confirmSignUp(mode.email, code);
      // Confirmed accounts aren't auto-authenticated by Cognito - sign in
      // right away with the same password they just chose, so confirming
      // the code is the last step they have to think about.
      await signIn(mode.email, mode.password);
      await navigateAfterSignIn(navigate);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That code didn't work - try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResend() {
    if (mode.name !== "confirm") return;
    setSubmitting(true);
    resetMessages();
    try {
      await resendConfirmationCode(mode.email);
      setInfo("Sent a new code.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not resend the code");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleForgotPassword(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    resetMessages();
    try {
      await forgotPassword(email);
      setMode({ name: "reset", email });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send a reset code");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (mode.name !== "reset") return;
    if (newPassword !== confirmPassword) {
      setError("Passwords don't match.");
      return;
    }
    setSubmitting(true);
    resetMessages();
    try {
      await confirmForgotPassword(mode.email, code, newPassword);
      await signIn(mode.email, newPassword);
      await navigateAfterSignIn(navigate);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reset your password");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogleSignIn() {
    resetMessages();
    try {
      await openSignIn(await buildLoginUrl());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start sign-in");
    }
  }

  function switchTo(name: Mode["name"]) {
    resetMessages();
    setCode("");
    setPassword("");
    setConfirmPassword("");
    setNewPassword("");
    setMode({ name } as Mode);
  }

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <Wordmark />
        <RotatingTagline />
        {searchParams.get("expired") === "1" && (
          <p className="error" style={{ marginBottom: 16 }}>
            Your session expired. Please sign in again.
          </p>
        )}

        {mode.name === "signin" && (
          <form className="form-grid" onSubmit={handleSignIn}>
            <label>
              Email
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>
            <label>
              Password
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </label>
            <button className="btn" type="submit" disabled={submitting}>
              {submitting ? "Signing in…" : "Sign In"}
            </button>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <button className="mute-btn" type="button" onClick={() => switchTo("signup")}>
                Create an account
              </button>
              <button className="mute-btn" type="button" onClick={() => switchTo("forgot")}>
                Forgot password?
              </button>
            </div>
            <p className="hint" style={{ fontSize: 12, textAlign: "center" }}>
              By creating an account, you agree to the <Link to="/terms">Terms of Service</Link>,{" "}
              <Link to="/privacy">Privacy Policy</Link> and{" "}
              <Link to="/community-guidelines">Community Guidelines</Link>.
            </p>
          </form>
        )}

        {mode.name === "signup" && (
          <form className="form-grid" onSubmit={handleSignUp}>
            <label>
              Email
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>
            <label>
              Password
              <input
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={8}
                required
              />
            </label>
            <label>
              Confirm password
              <input
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                minLength={8}
                required
              />
            </label>
            <button className="btn" type="submit" disabled={submitting}>
              {submitting ? "Creating account…" : "Create Account"}
            </button>
            <button className="mute-btn" type="button" onClick={() => switchTo("signin")}>
              Already have an account? Sign in
            </button>
          </form>
        )}

        {mode.name === "confirm" && (
          <form className="form-grid" onSubmit={handleConfirm}>
            <p className="hint">We emailed a code to {mode.email}.</p>
            <label>
              Code
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
              />
            </label>
            <button className="btn" type="submit" disabled={submitting}>
              {submitting ? "Confirming…" : "Confirm"}
            </button>
            <button className="mute-btn" type="button" onClick={handleResend} disabled={submitting}>
              Resend code
            </button>
          </form>
        )}

        {mode.name === "forgot" && (
          <form className="form-grid" onSubmit={handleForgotPassword}>
            <p className="hint">We&rsquo;ll email you a code to reset your password.</p>
            <label>
              Email
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>
            <button className="btn" type="submit" disabled={submitting}>
              {submitting ? "Sending…" : "Send reset code"}
            </button>
            <button className="mute-btn" type="button" onClick={() => switchTo("signin")}>
              Back to sign in
            </button>
          </form>
        )}

        {mode.name === "reset" && (
          <form className="form-grid" onSubmit={handleResetPassword}>
            <p className="hint">We emailed a code to {mode.email}.</p>
            <label>
              Code
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
              />
            </label>
            <label>
              New password
              <input
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                minLength={8}
                required
              />
            </label>
            <label>
              Confirm new password
              <input
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                minLength={8}
                required
              />
            </label>
            <button className="btn" type="submit" disabled={submitting}>
              {submitting ? "Resetting…" : "Reset Password"}
            </button>
          </form>
        )}

        {(mode.name === "signin" || mode.name === "signup") && (
          <div style={{ display: "flex", flexDirection: "column", marginTop: 16 }}>
            <button className="btn outline" type="button" onClick={handleGoogleSignIn}>
              Sign in with Google
            </button>
          </div>
        )}

        {info && <p className="hint">{info}</p>}
        {error && <p className="error">{error}</p>}
      </div>
    </div>
  );
}
