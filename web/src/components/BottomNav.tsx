import { Link, useLocation } from "react-router-dom";
import type { MessageKey } from "../i18n/locales/en";
import { t } from "../i18n";

// Every non-Admin's only navigation - a fixed tab bar along the bottom,
// on every screen size. A Facilitator gets one more tab, Topics (the
// topic catalog). TopNav.tsx decides who gets it; Admins keep the top
// bar's links and account menu.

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
      {name === "topics" && (
        <>
          <path
            d="M12 4c4.7 0 8.5 3.1 8.5 7s-3.8 7-8.5 7c-1 0-2-.1-2.9-.4L4.6 19.6l1.4-3.9C4.4 14.4 3.5 12.8 3.5 11 3.5 7.1 7.3 4 12 4z"
            fill={solid}
          />
          <path d="M8.6 9.9h6.8M8.6 13h4.4" stroke={detail} />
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

type TabIconName = "home" | "groups" | "meetings" | "topics" | "profile";

interface Tab {
  to: string;
  // A translation key - resolved at render time, not module load.
  label: MessageKey;
  icon: TabIconName;
}

const TABS: Tab[] = [
  { to: "/", label: "nav.home", icon: "home" },
  { to: "/chapters", label: "nav.groups", icon: "groups" },
  { to: "/meetings/mine", label: "nav.meetings", icon: "meetings" },
  { to: "/topic-catalog", label: "nav.topics", icon: "topics" },
  { to: "/profile", label: "nav.profile", icon: "profile" },
];

// One ordered list decides which tab owns a given path, instead of each
// tab guessing independently with its own regex (the old shape needed
// Groups to explicitly carve out Meetings' territory, since a meeting's
// page lives under its group's URL - /chapters/:id/meetings/:date - and
// every future route nested the same way would need its own exclusion
// added to every *other* tab's matcher). Here a route just needs its own
// rule added once, before the broader prefix it's nested under.
const ROUTE_OWNERS: Array<{ icon: TabIconName; test: (p: string) => boolean }> = [
  { icon: "home", test: (p) => p === "/" || p === "/guide" },
  {
    icon: "meetings",
    test: (p) => p.startsWith("/meetings") || /^\/chapters\/[^/]+\/meetings(\/|$)/.test(p),
  },
  { icon: "groups", test: (p) => p.startsWith("/chapters") },
  { icon: "topics", test: (p) => p.startsWith("/topic-catalog") },
  { icon: "profile", test: (p) => p === "/profile" },
];

function ownerTab(pathname: string): TabIconName | null {
  return ROUTE_OWNERS.find((owner) => owner.test(pathname))?.icon ?? null;
}

export function BottomNav({ showTopics }: { showTopics: boolean }) {
  const { pathname } = useLocation();
  const tabs = showTopics ? TABS : TABS.filter((tab) => tab.icon !== "topics");
  const activeIcon = ownerTab(pathname);
  return (
    <nav className="bottomnav" aria-label={t("nav.main")}>
      {tabs.map((tab) => {
        const active = tab.icon === activeIcon;
        return (
          <Link
            key={tab.to}
            to={tab.to}
            className={active ? "active" : ""}
            aria-current={active ? "page" : undefined}
          >
            <TabIcon name={tab.icon} active={active} />
            <span>{t(tab.label)}</span>
          </Link>
        );
      })}
    </nav>
  );
}
