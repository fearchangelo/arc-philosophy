import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { decodeClaims, getIdToken } from "../lib/auth";
import { locale, t } from "../i18n";

// The three intro screens ("You're already a philosopher" / "A discussion
// group, not a lecture" / "Find a conversation near you") shown over the
// app the first time it's opened - and once to every account that existed
// before them. Seen-ness is kept per account (UserProfile.introSeenAt via
// POST /me/intro-seen) and per device (localStorage, so a signed-out
// first open counts too and isn't repeated once they sign in).

const SEEN_KEY = "introSeen";

// Accounts that get the intro on every open (to review it).
const ALWAYS_SHOW_EMAILS = ["you@example.com"];

function alwaysShow(): boolean {
  const token = getIdToken();
  const email = token ? decodeClaims(token).email : undefined;
  return !!email && ALWAYS_SHOW_EMAILS.includes(email.toLowerCase());
}

// A horizontal swipe this far (px) turns the page.
const SWIPE_PX = 50;

function seenOnThisDevice(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

function markSeenOnThisDevice(): void {
  try {
    localStorage.setItem(SEEN_KEY, "1");
  } catch {
    // Private mode etc. - the account flag still covers a signed-in user.
  }
}

/** Whether to show the intro, settled once the profile (if any) loads. */
export function useIntroOnboarding(signedIn: boolean): [boolean, () => void] {
  const [show, setShow] = useState(() => !signedIn && !seenOnThisDevice());

  useEffect(() => {
    if (!signedIn) return;
    if (alwaysShow()) {
      setShow(true);
      return;
    }
    let cancelled = false;
    api
      .getMyProfile()
      .then((p) => {
        if (cancelled) return;
        if (p.introSeen) {
          markSeenOnThisDevice();
        } else if (seenOnThisDevice()) {
          // Seen signed out on this device, before this account existed.
          void api.markIntroSeen().catch(() => {});
        } else {
          setShow(true);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [signedIn]);

  function done() {
    markSeenOnThisDevice();
    if (getIdToken()) void api.markIntroSeen().catch(() => {});
    setShow(false);
  }

  return [show, done];
}

function Phi({ x, y, scale, fill }: { x: number; y: number; scale: number; fill: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <path
        d="M50 24 C22 24 10 37 10 50 C10 63 22 76 50 76 C78 76 90 63 90 50 C90 37 78 24 50 24 Z M50 31 C38 31 32 40 32 50 C32 60 38 69 50 69 C62 69 68 60 68 50 C68 40 62 31 50 31 Z"
        fill={fill}
        fillRule="evenodd"
      />
      <rect x="43" y="10" width="14" height="80" fill={fill} />
      <rect x="33" y="6" width="34" height="7" fill={fill} />
      <rect x="33" y="87" width="34" height="7" fill={fill} />
    </g>
  );
}

function Column({ x }: { x: number }) {
  return (
    <>
      <rect x={x + 2} y="308" width="52" height="10" rx="2" fill="#FFFFFF" />
      <rect x={x + 10} y="166" width="36" height="142" fill="#FFFFFF" />
      {[18, 28, 38].map((dx) => (
        <line
          key={dx}
          x1={x + dx}
          y1="172"
          x2={x + dx}
          y2="302"
          stroke="#BFDDE5"
          strokeWidth="3"
          strokeLinecap="round"
        />
      ))}
      <rect x={x} y="150" width="56" height="10" rx="2" fill="#FFFFFF" />
      <rect x={x + 6} y="159" width="44" height="8" fill="#FFFFFF" />
      <circle cx={x + 4} cy="163" r="6" fill="#FFFFFF" stroke="#BFDDE5" strokeWidth="2" />
      <circle cx={x + 52} cy="163" r="6" fill="#FFFFFF" stroke="#BFDDE5" strokeWidth="2" />
    </>
  );
}

function TempleArt() {
  return (
    <svg viewBox="0 60 390 360" aria-hidden="true">
      <path d="M0 100 C120 60 270 65 390 110 L390 380 C270 420 120 415 0 370 Z" fill="#EAF5F8" />
      <circle cx="195" cy="240" r="140" fill="#54ACBF" />
      <ellipse
        cx="195"
        cy="240"
        rx="182"
        ry="66"
        fill="none"
        stroke="#26658C"
        strokeOpacity="0.35"
        strokeWidth="3"
        strokeDasharray="8 10"
        transform="rotate(-14 195 240)"
      />
      <rect x="90" y="318" width="210" height="12" rx="2" fill="#FFFFFF" />
      <rect x="72" y="330" width="246" height="14" rx="2" fill="#26658C" />
      <rect x="56" y="344" width="278" height="14" rx="2" fill="#1C4E6D" />
      <Column x={92} />
      <Column x={167} />
      <Column x={242} />
      <Phi x={47} y={125} scale={0.3} fill="#26658C" />
      <Phi x={321} y={159} scale={0.22} fill="#FFFFFF" />
      <Phi x={313} y={291} scale={0.18} fill="#26658C" />
    </svg>
  );
}

function DiscussionArt() {
  return (
    <div className="intro-art-stack">
      <svg viewBox="0 0 390 400" aria-hidden="true">
        <path d="M0 90 C140 50 260 60 390 100 L390 360 C270 400 120 395 0 350 Z" fill="#EAF5F8" />
        <circle cx="195" cy="245" r="142" fill="#54ACBF" />
        <Phi x={22} y={106} scale={0.24} fill="#26658C" />
        <Phi x={351} y={321} scale={0.18} fill="#26658C" />
      </svg>
      <img src="/onboarding/discussion.png" alt={t("intro.discussionAlt")} />
    </div>
  );
}

function GlobeArt() {
  return (
    <svg viewBox="0 0 390 430" aria-hidden="true">
      <path d="M0 80 C130 40 270 40 390 90 L390 380 C270 425 120 420 0 375 Z" fill="#EAF5F8" />
      <circle cx="195" cy="245" r="140" fill="#54ACBF" />
      <ellipse cx="190" cy="380" rx="78" ry="9" fill="#26658C" fillOpacity="0.25" />
      <circle cx="190" cy="262" r="104" fill="#26658C" />
      <path
        d="M120 200 C150 182 180 192 170 222 C162 244 130 252 128 278 C126 302 102 292 94 262 C90 232 102 212 120 200 Z"
        fill="#54ACBF"
      />
      <path
        d="M210 172 C250 166 282 202 276 238 C270 266 240 256 230 282 C220 312 246 332 220 350 C196 362 182 332 196 306 C206 286 184 266 194 236 C200 212 190 184 210 172 Z"
        fill="#54ACBF"
      />
      <line x1="99.9" y1="210" x2="280.1" y2="210" stroke="#FFFFFF" strokeWidth="4" />
      <line x1="86" y1="262" x2="294" y2="262" stroke="#FFFFFF" strokeWidth="4" />
      <line x1="99.9" y1="314" x2="280.1" y2="314" stroke="#FFFFFF" strokeWidth="4" />
      <ellipse cx="190" cy="262" rx="50" ry="104" fill="none" stroke="#FFFFFF" strokeWidth="4" />
      <line x1="190" y1="158" x2="190" y2="366" stroke="#FFFFFF" strokeWidth="4" />
      <circle cx="190" cy="262" r="104" fill="none" stroke="#FFFFFF" strokeWidth="5" />
      <ellipse cx="262" cy="214" rx="18" ry="6" fill="#0E2A3B" fillOpacity="0.35" />
      <path
        d="M262 96 C236 96 218 115 218 139 C218 172 262 212 262 212 C262 212 306 172 306 139 C306 115 288 96 262 96 Z"
        fill="#FFFFFF"
        stroke="#26658C"
        strokeWidth="5"
      />
      <circle cx="262" cy="139" r="24" fill="#26658C" />
      <Phi x={247} y={124} scale={0.3} fill="#FFFFFF" />
      <Phi x={52} y={114} scale={0.28} fill="#26658C" />
      <Phi x={320} y={310} scale={0.2} fill="#FFFFFF" />
      <Phi x={54} y={332} scale={0.16} fill="#26658C" />
    </svg>
  );
}

function Arrow({ back = false }: { back?: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {back ? (
        <>
          <path d="M19 12H5" />
          <path d="M11 6l-6 6 6 6" />
        </>
      ) : (
        <>
          <path d="M5 12h14" />
          <path d="M13 6l6 6-6 6" />
        </>
      )}
    </svg>
  );
}

export function IntroOnboarding({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [reach, setReach] = useState<{ attendance: number; countries: number } | null>(null);

  useEffect(() => {
    api
      .getLastWeekReach()
      .then(setReach)
      .catch(() => {});
  }, []);

  const last = step === 2;
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  function onTouchStart(e: React.TouchEvent) {
    const touch = e.touches[0];
    touchStart.current = { x: touch.clientX, y: touch.clientY };
  }

  // Swipe left for the next page, right for the previous one.
  function onTouchEnd(e: React.TouchEvent) {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start) return;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy)) return;
    if (dx < 0 && !last) setStep(step + 1);
    if (dx > 0 && step > 0) setStep(step - 1);
  }

  return (
    <div className="intro-overlay" role="dialog" aria-modal="true" aria-label={t("intro.label")}>
      <div className="intro-screen" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        {step === 0 ? (
          <div className="intro-brand">
            Practical
            <br />
            Philosophy
          </div>
        ) : (
          <button
            type="button"
            className="intro-back"
            aria-label={t("intro.back")}
            onClick={() => setStep(step - 1)}
          >
            <Arrow back />
          </button>
        )}

        <div className={`intro-art intro-art-${step}`}>
          {step === 0 && <TempleArt />}
          {step === 1 && <DiscussionArt />}
          {step === 2 && <GlobeArt />}
        </div>

        <div className="intro-copy">
          {step === 0 && (
            <>
              <h1>{t("intro.hookTitle")}</h1>
              <p>{t("intro.hookBody")}</p>
            </>
          )}
          {step === 1 && (
            <>
              <h1>{t("intro.whatTitle")}</h1>
              <p>{t("intro.whatBody")}</p>
              {reach && reach.attendance > 0 && (
                <div className="intro-stat">
                  <strong>{reach.attendance.toLocaleString(locale())}</strong>
                  <span>
                    {reach.countries > 1
                      ? t("intro.statCountries", { countries: reach.countries })
                      : t("intro.statOneCountry")}
                  </span>
                </div>
              )}
            </>
          )}
          {step === 2 && (
            <>
              <h1>{t("intro.startTitle")}</h1>
              <p>{t("intro.startBody")}</p>
            </>
          )}
        </div>

        <div className="intro-footer">
          <div className="intro-dots" aria-label={t("intro.step", { step: step + 1 })}>
            {[0, 1, 2].map((i) => (
              <span key={i} className={i === step ? "active" : undefined} />
            ))}
          </div>
          <div className={last ? "intro-actions intro-actions-last" : "intro-actions"}>
            {!last && (
              <button type="button" className="intro-skip" onClick={() => setStep(2)}>
                {t("intro.skip")}
              </button>
            )}
            <button
              type="button"
              className="btn intro-next"
              onClick={() => (last ? onDone() : setStep(step + 1))}
            >
              {last ? t("intro.getStarted") : t("intro.next")}
              <Arrow />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
