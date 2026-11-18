import { useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { AppleSignInButton } from "../components/AppleSignInButton";
import { LanguagePicker } from "../components/LanguagePicker";
import { LegalModal, type LegalDoc } from "../components/LegalModal";
import { PasswordInput } from "../components/PasswordInput";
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
import { t, Trans } from "../i18n";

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
  const [legalDoc, setLegalDoc] = useState<LegalDoc | null>(null);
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
      const message = err instanceof Error ? err.message : t("auth.signInFailed");
      // A confirmed-but-never-verified account (they closed the tab after
      // signing up, or the code expired) - send them back to the same
      // confirm step instead of a dead-end error.
      if (message.includes("UserNotConfirmedException")) {
        setMode({ name: "confirm", email, password });
      } else {
        setError(t("auth.incorrectEmailOrPassword"));
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSignUp(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirmPassword) {
      setError(t("auth.passwordsDontMatch"));
      return;
    }
    setSubmitting(true);
    resetMessages();
    try {
      await signUp(email, password);
      setMode({ name: "confirm", email, password });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("auth.couldNotCreateAccount"));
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
      setError(err instanceof Error ? err.message : t("auth.codeDidntWork"));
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
      setInfo(t("auth.sentNewCode"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("auth.couldNotResendCode"));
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
      setError(err instanceof Error ? err.message : t("auth.couldNotSendResetCode"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (mode.name !== "reset") return;
    if (newPassword !== confirmPassword) {
      setError(t("auth.passwordsDontMatch"));
      return;
    }
    setSubmitting(true);
    resetMessages();
    try {
      await confirmForgotPassword(mode.email, code, newPassword);
      await signIn(mode.email, newPassword);
      await navigateAfterSignIn(navigate);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("auth.couldNotResetPassword"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogleSignIn() {
    resetMessages();
    try {
      await openSignIn(await buildLoginUrl());
    } catch (err) {
      setError(err instanceof Error ? err.message : t("auth.couldNotStartSignIn"));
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
            {t("auth.sessionExpired")}
          </p>
        )}

        {mode.name === "signin" && (
          <form className="form-grid" onSubmit={handleSignIn}>
            <label>
              {t("auth.email")}
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>
            <label>
              {t("auth.password")}
              <PasswordInput
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </label>
            <button className="btn" type="submit" disabled={submitting}>
              {submitting ? t("auth.signingIn") : t("auth.signIn")}
            </button>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <button className="text-btn" type="button" onClick={() => switchTo("signup")}>
                {t("auth.createAnAccount")}
              </button>
              <button className="text-btn" type="button" onClick={() => switchTo("forgot")}>
                {t("auth.forgotPassword")}
              </button>
            </div>
            <p className="hint" style={{ fontSize: 12, textAlign: "center" }}>
              <Trans
                k="auth.termsNotice"
                values={{
                  terms: (
                    <button type="button" className="link-btn" onClick={() => setLegalDoc("terms")}>
                      {t("legal.terms")}
                    </button>
                  ),
                  privacy: (
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => setLegalDoc("privacy")}
                    >
                      {t("legal.privacy")}
                    </button>
                  ),
                  guidelines: (
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => setLegalDoc("guidelines")}
                    >
                      {t("legal.guidelines")}
                    </button>
                  ),
                }}
              />
            </p>
          </form>
        )}

        {mode.name === "signup" && (
          <form className="form-grid" onSubmit={handleSignUp}>
            <label>
              {t("auth.email")}
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>
            <label>
              {t("auth.password")}
              <PasswordInput
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={8}
                required
              />
            </label>
            <label>
              {t("auth.confirmPassword")}
              <PasswordInput
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                minLength={8}
                required
              />
            </label>
            <button className="btn" type="submit" disabled={submitting}>
              {submitting ? t("auth.creatingAccount") : t("auth.createAccount")}
            </button>
            <button className="text-btn" type="button" onClick={() => switchTo("signin")}>
              {t("auth.alreadyHaveAccount")}
            </button>
          </form>
        )}

        {mode.name === "confirm" && (
          <form className="form-grid" onSubmit={handleConfirm}>
            <p className="hint">{t("auth.emailedCode", { email: mode.email })}</p>
            <label>
              {t("auth.code")}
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
              {submitting ? t("auth.confirming") : t("common.confirm")}
            </button>
            <button className="text-btn" type="button" onClick={handleResend} disabled={submitting}>
              {t("auth.resendCode")}
            </button>
          </form>
        )}

        {mode.name === "forgot" && (
          <form className="form-grid" onSubmit={handleForgotPassword}>
            <p className="hint">{t("auth.resetIntro")}</p>
            <label>
              {t("auth.email")}
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>
            <button className="btn" type="submit" disabled={submitting}>
              {submitting ? t("common.sending") : t("auth.sendResetCode")}
            </button>
            <button className="text-btn" type="button" onClick={() => switchTo("signin")}>
              {t("auth.backToSignIn")}
            </button>
          </form>
        )}

        {mode.name === "reset" && (
          <form className="form-grid" onSubmit={handleResetPassword}>
            <p className="hint">{t("auth.emailedCode", { email: mode.email })}</p>
            <label>
              {t("auth.code")}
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
              {t("auth.newPassword")}
              <PasswordInput
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                minLength={8}
                required
              />
            </label>
            <label>
              {t("auth.confirmNewPassword")}
              <PasswordInput
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                minLength={8}
                required
              />
            </label>
            <button className="btn" type="submit" disabled={submitting}>
              {submitting ? t("auth.resetting") : t("auth.resetPassword")}
            </button>
          </form>
        )}

        {(mode.name === "signin" || mode.name === "signup") && (
          <div className="auth-alt-signin">
            <AppleSignInButton onError={setError} />
            <button className="btn outline" type="button" onClick={handleGoogleSignIn}>
              {t("auth.signInWithGoogle")}
            </button>
          </div>
        )}

        <div className="language-divider">
          <LanguagePicker />
        </div>

        {info && <p className="hint">{info}</p>}
        {error && <p className="error">{error}</p>}
      </div>

      {legalDoc && <LegalModal doc={legalDoc} onClose={() => setLegalDoc(null)} />}
    </div>
  );
}
