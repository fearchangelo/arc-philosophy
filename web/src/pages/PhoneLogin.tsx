import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Wordmark } from "../components/Wordmark";
import { api } from "../lib/api";
import { getIdToken } from "../lib/auth";
import { initiateCustomAuth, requestOtp, verifyOtp } from "../lib/phone-auth";
import { COUNTRY_CODES, DEFAULT_COUNTRY_ISO2, flagEmoji } from "../lib/countryCodes";
import { useLockViewport } from "../lib/useLockViewport";

type Step =
  | { name: "phone" }
  | { name: "code"; session: string; username: string; displayNumber: string };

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
      setError(err instanceof Error ? err.message : "Could not send code");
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
        // Phone/OTP accounts have no name claim at all (unlike Google
        // federation's given_name/family_name), so a brand-new one would
        // otherwise show up as "Member" everywhere - chat, the roster,
        // reviews - until someone thinks to visit Profile on their own.
        // hasCustomDisplayName is false only for an account that's never
        // set one, so returning phone users skip straight past this.
        const profile = await api.getMyProfile().catch(() => null);
        const needsName = Boolean(profile && !profile.hasCustomDisplayName);
        if (!needsName) {
          navigate("/");
        } else {
          // A genuinely brand-new signup (no groups yet either) gets the
          // full "Get Started" onboarding treatment (Home.tsx's checklist
          // starts here) - a returning phone user who simply never got
          // around to setting a name, but already has real groups/
          // meetings, gets the older, gentler nudge instead (still shows
          // everything else on Profile - see Profile.tsx's showWelcome).
          const memberships = await api.getMyMemberships().catch(() => []);
          navigate(memberships.length === 0 ? "/profile?onboarding=1" : "/profile?welcome=1");
        }
      } else {
        setStep({ ...step, session: result.session });
        setCode("");
        setError("That code didn't match - try again.");
      }
    } catch (err) {
      // Attempts exhausted (Cognito's NotAuthorizedException) or the code
      // expired - start over rather than retrying against a dead session.
      setError(err instanceof Error ? err.message : "Sign-in failed");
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
              Phone number
              <div style={{ display: "flex", gap: 8 }}>
                <select
                  value={countryIso2}
                  onChange={(e) => setCountryIso2(e.target.value)}
                  aria-label="Country code"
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
              {submitting ? "Sending…" : "Send code"}
            </button>
          </form>
        )}

        {step.name === "code" && (
          <form className="form-grid" onSubmit={handleVerify}>
            <p className="hint">We texted a code to {step.displayNumber}.</p>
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
              {submitting ? "Verifying…" : "Verify"}
            </button>
            <button
              className="mute-btn"
              type="button"
              onClick={() => {
                setStep({ name: "phone" });
                setCode("");
                setError(null);
              }}
            >
              Use a different number
            </button>
          </form>
        )}

        {error && <p className="error">{error}</p>}
      </div>
    </div>
  );
}
