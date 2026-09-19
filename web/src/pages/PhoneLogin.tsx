import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Wordmark } from "../components/Wordmark";
import { getIdToken } from "../lib/auth";
import { initiateCustomAuth, requestOtp, verifyOtp } from "../lib/phone-auth";

type Step = { name: "phone" } | { name: "code"; session: string };

export function PhoneLogin() {
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>({ name: "phone" });
  const [phoneNumber, setPhoneNumber] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (getIdToken()) return <Navigate to="/chapters" replace />;

  async function handleSendCode(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await requestOtp(phoneNumber);
      const { session } = await initiateCustomAuth(phoneNumber);
      setStep({ name: "code", session });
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
      const result = await verifyOtp(phoneNumber, step.session, code);
      if (result.status === "success") {
        navigate("/chapters");
      } else {
        setStep({ name: "code", session: result.session });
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
    <div className="page" style={{ textAlign: "center", paddingTop: 80 }}>
      <div style={{ display: "flex", justifyContent: "center", marginBottom: 40 }}>
        <Wordmark />
      </div>

      {step.name === "phone" && (
        <form className="form-grid" style={{ margin: "0 auto", textAlign: "left" }} onSubmit={handleSendCode}>
          <label>
            Phone number
            <input
              type="tel"
              placeholder="+14155552671"
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              required
            />
          </label>
          <button className="btn" type="submit" disabled={submitting}>
            {submitting ? "Sending…" : "Send code"}
          </button>
        </form>
      )}

      {step.name === "code" && (
        <form className="form-grid" style={{ margin: "0 auto", textAlign: "left" }} onSubmit={handleVerify}>
          <p style={{ color: "var(--muted)", fontSize: 13 }}>
            We texted a code to {phoneNumber}.
          </p>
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
  );
}
