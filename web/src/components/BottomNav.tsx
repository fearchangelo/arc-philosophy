import { Link, useLocation } from "react-router-dom";

// A plain Member's (no Facilitator role, not an Admin) only navigation -
// a fixed tab bar along the bottom, on every screen size. TopNav.tsx
// decides who gets it; everyone else keeps the top bar's links and
// account menu.

// Black-and-white tab icons: an outline in the muted gray when
// inactive, a solid ink shape (details cut out in the surface color)
// when active.
function TabIcon({ name, active }: { name: Tab["icon"]; active: boolean }) {
  const solid = active ? "currentColor" : "none";
  const detail = active ? "var(--surface)" : "currentColor";
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {name === "home" && (
        <>
          <path
            d="M4 10.2 12 3.8l8 6.4v9a1.6 1.6 0 0 1-1.6 1.6H5.6A1.6 1.6 0 0 1 4 19.2z"
            fill={solid}
          />
          <path d="M10 16.6h4" stroke={detail} />
        </>
      )}
      {name === "groups" && (
        <>
          <circle cx="16.5" cy="8.6" r="2.6" fill={solid} />
          <path d="M14.6 13.6a4.6 4.6 0 0 1 6.4 4.2v1.1h-4.4" fill={solid} />
          <circle cx="9" cy="8" r="3.2" fill={solid} />
          <path d="M3 19.4a6 6 0 0 1 12 0z" fill={solid} />
        </>
      )}
      {name === "meetings" && (
        <>
          <rect x="4" y="5.4" width="16" height="15.2" rx="2.6" fill={solid} />
          <path d="M8.5 3.4v4M15.5 3.4v4" />
          <path d="M8 11.8h8M8 15.8h5" stroke={detail} />
        </>
      )}
      {name === "profile" && (
        <>
          <circle cx="12" cy="8.2" r="3.8" fill={solid} />
          <path d="M4.8 20.2a7.2 7.2 0 0 1 14.4 0z" fill={solid} />
        </>
      )}
    </svg>
  );
}

interface Tab {
  to: string;
  label: string;
  icon: "home" | "groups" | "meetings" | "profile";
  // Which paths count as "on this tab" - wider than `to` itself where a
  // tab owns more than one page (Meetings: mine and nearby).
  matches: (pathname: string) => boolean;
}

const TABS: Tab[] = [
  { to: "/", label: "Home", icon: "home", matches: (p) => p === "/" || p === "/guide" },
  { to: "/chapters", label: "Groups", icon: "groups", matches: (p) => p.startsWith("/chapters") },
  {
    to: "/meetings/mine",
    label: "Meetings",
    icon: "meetings",
    matches: (p) => p.startsWith("/meetings"),
  },
  { to: "/profile", label: "Profile", icon: "profile", matches: (p) => p === "/profile" },
];

export function BottomNav() {
  const { pathname } = useLocation();
  return (
    <nav className="bottomnav" aria-label="Main">
      {TABS.map((tab) => {
        const active = tab.matches(pathname);
        return (
          <Link
            key={tab.to}
            to={tab.to}
            className={active ? "active" : ""}
            aria-current={active ? "page" : undefined}
          >
            <TabIcon name={tab.icon} active={active} />
            <span>{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
