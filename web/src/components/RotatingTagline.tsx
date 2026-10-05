import { useEffect, useState } from "react";
import { t } from "../i18n";

// App Notes' sign-in page: a rotating set of taglines instead of one
// static line - cycled on a plain interval, not tied to any user action.
// Shared by Login.tsx and EmailLogin.tsx so both screens rotate the same
// lines.
const TAGLINES = ["auth.tagline1", "auth.tagline2", "auth.tagline3", "auth.tagline4"] as const;
const TAGLINE_INTERVAL_MS = 4000;

export function RotatingTagline() {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setIndex((i) => (i + 1) % TAGLINES.length);
    }, TAGLINE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);

  return (
    <p style={{ color: "var(--muted)", marginBottom: 28, minHeight: "2.6em" }}>
      {t(TAGLINES[index])}
    </p>
  );
}
