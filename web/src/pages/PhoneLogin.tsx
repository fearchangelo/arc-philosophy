import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Wordmark } from "../components/Wordmark";
import { getIdToken, navigateAfterSignIn } from "../lib/auth";
import { initiateCustomAuth, requestOtp, verifyOtp } from "../lib/phone-auth";
import { COUNTRY_CODES, DEFAULT_COUNTRY_ISO2, flagEmoji } from "../lib/countryCodes";
import { useLockViewport } from "../lib/useLockViewport";
import { t } from "../i18n";

type Step =
  { name: "phone" } | { name: "code"; session: string; username: string; displayNumber: string };

// DISABLED: phone sign-in is switched off for now. App.tsx only renders
// this page when PHONE_SIGNIN_ENABLED (lib/phone-auth.ts) is true, and
// redirects /login/phone to /login otherwise.
export function PhoneLogin() {
  const navigate = useNavigate();
  useLockViewport();
  const [step, setStep] = useState<Step>({ name: "phone" });
  const [countryIso2, setCountryIso2] = useState(DEFAULT_COUNTRY_ISO2);
  const [localNumber, setLocalNumber] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (getIdToken()) return <Navigate to="/" replace />;

  const country = COUNTRY_CODES.find((c) => c.iso2 === countryIso2) ?? COUNTRY_CODES[0];
  const e164 = `${country.dialCode}${localNumber.replace(/\D/g, "")}`;

  async function handleSendCode(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const { username } = await requestOtp(e164);
      const { session } = await initiateCustomAuth(username);
      setStep({ name: "code", session, username, displayNumber: e164 });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("auth.couldNotSendCode"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    if (step.name !== "code") return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await verifyOtp(step.username, step.session, code);
      if (result.status === "success") {
        await navigateAfterSignIn(navigate);
      } else {
        setStep({ ...step, session: result.session });
        setCode("");
        setError(t("auth.codeDidntMatch"));
      }
    } catch (err) {
      // Attempts exhausted (Cognito's NotAuthorizedException) or the code
      // expired - start over rather than retrying against a dead session.
      setError(err instanceof Error ? err.message : t("auth.signInFailed"));
      setStep({ name: "phone" });
      setCode("");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <Wordmark />

        {step.name === "phone" && (
          <form className="form-grid" onSubmit={handleSendCode}>
            <label>
              {t("auth.phoneNumber")}
              <div style={{ display: "flex", gap: 8 }}>
                <select
                  value={countryIso2}
                  onChange={(e) => setCountryIso2(e.target.value)}
                  aria-label={t("auth.countryCode")}
                  style={{ flex: "0 0 auto", maxWidth: 130 }}
                >
                  {COUNTRY_CODES.map((c) => (
                    <option key={c.iso2} value={c.iso2}>
                      {flagEmoji(c.iso2)} {c.dialCode}
                    </option>
                  ))}
                </select>
                <input
                  type="tel"
                  placeholder="4155552671"
                  value={localNumber}
                  onChange={(e) => setLocalNumber(e.target.value)}
                  style={{ flex: 1 }}
                  required
                />
              </div>
            </label>
            <button className="btn" type="submit" disabled={submitting || !localNumber.trim()}>
              {submitting ? t("common.sending") : t("auth.sendCode")}
            </button>
          </form>
        )}

        {step.name === "code" && (
          <form className="form-grid" onSubmit={handleVerify}>
            <p className="hint">{t("auth.textedCode", { number: step.displayNumber })}</p>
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
              {submitting ? t("auth.verifying") : t("auth.verify")}
            </button>
            <button
              className="text-btn"
              type="button"
              onClick={() => {
                setStep({ name: "phone" });
                setCode("");
                setError(null);
              }}
            >
              {t("auth.useDifferentNumber")}
            </button>
          </form>
        )}

        {error && <p className="error">{error}</p>}
      </div>
    </div>
  );
}
