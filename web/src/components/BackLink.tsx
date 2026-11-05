import { useEffect, type MouseEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import type { MessageKey } from "../i18n/locales/en";
import { t } from "../i18n";

// Every "← Back to …" link in the app. It goes back to the page you were
// actually on before (browser history) and names it - "Back to Group",
// "Back to Meeting" - rather than always pointing at one fixed page.
// `to` is only the fallback for when there's no earlier page in this app
// to go back to (a shared link opened directly, a fresh tab).
//
// React Router keeps each history entry's position in history.state.idx;
// HistoryTracker (mounted once in App.tsx) records which path sits at each
// position, so the link can tell where "back" leads before going there.
const pathsByIdx: string[] = [];

function currentIdx(): number {
  const state = window.history.state as { idx?: number } | null;
  return typeof state?.idx === "number" ? state.idx : 0;
}

export function HistoryTracker() {
  const location = useLocation();
  useEffect(() => {
    pathsByIdx[currentIdx()] = location.pathname;
  }, [location]);
  return null;
}

// What a path is called in "Back to …" - matched loosely enough to cover a
// /:lang/ prefix.
function labelKeyFor(path: string): MessageKey {
  const p = path.replace(/^\/[a-z]{2}(-[A-Za-z]+)?(?=\/chapters\/)/, "");
  if (p === "/" || p === "") return "back.home";
  if (/^\/chapters\/?$/.test(p)) return "back.groups";
  if (/^\/chapters\/[^/]+\/?$/.test(p)) return "back.group";
  if (/^\/chapters\/[^/]+\/meetings\/?$/.test(p)) return "back.nextMeetings";
  if (/^\/chapters\/[^/]+\/meetings\/[^/]+\/?$/.test(p)) return "back.meeting";
  if (/^\/meetings\/mine\/?$/.test(p)) return "back.meetings";
  if (/^\/inbox\/?$/.test(p)) return "back.inbox";
  if (/^\/profile\/?$/.test(p)) return "back.profile";
  return "back.generic";
}

export function BackLink({
  to,
  className = "link-btn",
  style = { display: "inline-block", marginBottom: 12 },
}: {
  to: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  const navigate = useNavigate();
  const idx = currentIdx();
  const previous = idx > 0 ? pathsByIdx[idx - 1] : undefined;
  const target = previous ?? to;

  return (
    <Link
      className={className}
      style={style}
      to={target}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        if (previous) {
          e.preventDefault();
          navigate(-1);
        }
      }}
    >
      {t(labelKeyFor(target))}
    </Link>
  );
}
