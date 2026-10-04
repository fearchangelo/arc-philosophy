import { useEffect, useState } from "react";

// App Notes' sign-in page: a rotating set of taglines instead of one
// static line - cycled on a plain interval, not tied to any user action.
// Shared by Login.tsx and EmailLogin.tsx so both screens rotate the same
// lines.
const TAGLINES = [
  "In-person meetups around the globe.",
  "Bringing philosophy back to its roots.",
  "Share your wisdom and grow with other deep thinkers.",
  "Meet people in-person to discuss ideas that matter.",
];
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
    <p style={{ color: "var(--muted)", marginBottom: 28, minHeight: "2.6em" }}>{TAGLINES[index]}</p>
  );
}
