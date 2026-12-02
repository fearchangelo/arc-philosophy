import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import {
  api,
  INBOX_CHANGED_EVENT,
  NOTIFICATIONS_CHANGED_EVENT,
  PROFILE_UPDATED_EVENT,
} from "../lib/api";
import { getIdToken, decodeClaims, isAdmin } from "../lib/auth";
import { initials } from "../lib/initials";
import { signOut } from "../lib/signOut";
import { useSuspended } from "../lib/suspension";
import { BottomNav } from "./BottomNav";
import { Wordmark } from "./Wordmark";
import { t } from "../i18n";

// Remembered per user on this device, so a returning Facilitator's
// Topics tab doesn't pop in late while getMyLeaderships() loads. Only a hint - the fresh
// answer always replaces it.
function facilitatorKey(sub: string): string {
  return `philosophy.is_facilitator.${sub}`;
}

function readCachedFacilitator(sub: string): boolean | null {
  try {
    const v = localStorage.getItem(facilitatorKey(sub));
    return v === null ? null : v === "1";
  } catch {
    return null;
  }
}

function cacheFacilitator(sub: string, value: boolean): void {
  try {
    localStorage.setItem(facilitatorKey(sub), value ? "1" : "0");
  } catch {
    // Not remembered - next load just waits for the API again.
  }
}

// react-router-dom v6's NavLink doesn't apply an "active" class string on
// its own - it hands back an isActive flag via a className function.
function navLinkClass({ isActive }: { isActive: boolean }): string {
  return isActive ? "active" : "";
}

// A horizontal top bar (Meetup's layout, not this app's previous persistent
// side column) - the account menu (avatar + dropdown) carries every nav
// link that used to live in the sidebar, including the Admin section.
export function TopNav() {
  const { pathname } = useLocation();
  const token = getIdToken();
  const claims = token ? decodeClaims(token) : null;
  const admin = claims ? isAdmin(claims) : false;
  const sub = claims?.sub ?? "";
  // A suspended account gets the bare wordmark bar below - and none of
  // the badge/role lookups, which the API would refuse anyway.
  const suspended = useSuspended();
  const [open, setOpen] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [profilePictureUrl, setProfilePictureUrl] = useState<string | null>(null);
  // A photo URL that fails to load falls back to the initials circle
  // instead of a broken image. Reset whenever the URL changes.
  const [photoFailed, setPhotoFailed] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [inboxUnread, setInboxUnread] = useState(0);
  // A Facilitator leads at least one chapter (independent of the Admin
  // tier) - same check AdminTopicCatalog.tsx uses to gate the full topic
  // catalog server-side. Nav-level equivalent here: a plain Member (no
  // leadership anywhere) doesn't get a "Topics" link at all, rather than
  // one that only ever shows them the last 5 entries. null until known.
  const [isFacilitator, setIsFacilitator] = useState<boolean | null>(() =>
    sub ? readCachedFacilitator(sub) : null,
  );
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!token) return;
    api
      .getMyProfile()
      .then((p) => {
        setDisplayName(p.displayName);
        setProfilePictureUrl(p.profilePictureUrl);
      })
      .catch(() => {});
    // The avatar follows profile edits made after this loaded (api.ts's
    // updateMyProfile) - the saved name is "First Last", so its initials.
    function onProfileUpdated(e: Event) {
      const p = (e as CustomEvent<{ displayName?: string; profilePictureUrl?: string }>).detail;
      if (p?.displayName) setDisplayName(p.displayName);
      if (p?.profilePictureUrl !== undefined) setProfilePictureUrl(p.profilePictureUrl || null);
    }
    window.addEventListener(PROFILE_UPDATED_EVENT, onProfileUpdated);
    return () => window.removeEventListener(PROFILE_UPDATED_EVENT, onProfileUpdated);
  }, [token]);

  useEffect(() => setPhotoFailed(false), [profilePictureUrl]);

  useEffect(() => {
    if (!token || suspended) return;
    // Not polled - see Notifications.tsx's header comment for why
    // near-real-time delivery isn't the point here. Recounted on every
    // page change instead, and when Notifications.tsx reads or deletes
    // some: counting once per app load left a stale badge showing
    // notifications that had long since been read.
    let cancelled = false;
    const recount = () =>
      api
        .listNotifications()
        .then((list) => {
          if (!cancelled) setUnreadCount(list.filter((n) => !n.read).length);
        })
        .catch(() => {});
    recount();
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, recount);
    return () => {
      cancelled = true;
      window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, recount);
    };
  }, [token, pathname, suspended]);

  // The Inbox's badge - recounted the same way as the bell's above.
  useEffect(() => {
    if (!token || suspended) return;
    let cancelled = false;
    const recount = () =>
      api
        .listInbox()
        .then((r) => {
          if (!cancelled) setInboxUnread(r.unreadCount);
        })
        .catch(() => {});
    recount();
    window.addEventListener(INBOX_CHANGED_EVENT, recount);
    return () => {
      cancelled = true;
      window.removeEventListener(INBOX_CHANGED_EVENT, recount);
    };
  }, [token, pathname, suspended]);

  useEffect(() => {
    if (!token || admin || suspended) return;
    api
      .getMyLeaderships()
      .then((ids) => {
        setIsFacilitator(ids.length > 0);
        cacheFacilitator(sub, ids.length > 0);
      })
      .catch(() => {});
  }, [token, admin, sub, suspended]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // The sign-in screens (Login.tsx, EmailLogin.tsx, PhoneLogin.tsx,
  // Callback.tsx) are a single full-screen card with its own wordmark - a
  // bar on top would repeat the logo, cover the card's top edge and sit
  // over the language sheet.
  if (!token && (pathname.startsWith("/login") || pathname === "/callback")) return null;

  if (!token) {
    // A signed-out visitor still gets a minimal bar (public browsing -
    // see App.tsx's /chapters routes) - just the wordmark, a way back to
    // the directory, none of the account-specific chrome below that
    // assumes a real session. No Sign In button: signed-out visitors land
    // on the sign-in screen already (auth.ts's SIGN_IN_PATH).
    return (
      <header className="topnav">
        <Link to="/chapters" style={{ textDecoration: "none" }}>
          <Wordmark />
        </Link>
      </header>
    );
  }

  if (suspended) {
    // Just the wordmark, which leads back to the suspension notice
    // (Suspended.tsx) - there's nowhere else for the nav to go.
    return (
      <header className="topnav">
        <Link to="/" style={{ textDecoration: "none" }}>
          <Wordmark />
        </Link>
      </header>
    );
  }

  const bell = (
    <Link to="/notifications" className="topnav-bell" aria-label={t("nav.notifications")}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </svg>
      {unreadCount > 0 && (
        <span className="topnav-bell-badge">{unreadCount > 9 ? "9+" : unreadCount}</span>
      )}
    </Link>
  );

  // Direct messages, just left of the bell (Inbox.tsx).
  const inboxLink = (
    <Link to="/inbox" className="topnav-bell" aria-label={t("nav.inbox")}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="m3 7 9 6 9-6" />
      </svg>
      {inboxUnread > 0 && (
        <span className="topnav-bell-badge">{inboxUnread > 9 ? "9+" : inboxUnread}</span>
      )}
    </Link>
  );

  // Anyone but an Admin - Member or Facilitator: the top bar keeps only
  // the wordmark, the Inbox and the bell, and BottomNav.tsx carries all the
  // navigation (plus a Topics tab for a Facilitator). Sign out lives on
  // Profile.tsx; the Guide is a button on Home.tsx.
  if (!admin) {
    return (
      <>
        <header className="topnav">
          <Link to="/" style={{ textDecoration: "none" }}>
            <Wordmark />
          </Link>
          <div className="topnav-right">
            {inboxLink}
            {bell}
          </div>
        </header>
        <BottomNav showTopics={isFacilitator === true} />
      </>
    );
  }

  return (
    <header className="topnav">
      <Link to="/" style={{ textDecoration: "none" }}>
        <Wordmark />
      </Link>

      <div className="topnav-links">
        <NavLink to="/chapters" end className={navLinkClass}>
          {t("nav.groups")}
        </NavLink>
        {admin && (
          <NavLink to="/admin/meetings" end className={navLinkClass}>
            {t("nav.upcomingMeetings")}
          </NavLink>
        )}
        {admin && (
          <NavLink to="/admin/meetings/past" className={navLinkClass}>
            {t("nav.pastMeetings")}
          </NavLink>
        )}
        {!admin && (
          <NavLink to="/meetings/mine" className={navLinkClass}>
            {t("nav.myMeetings")}
          </NavLink>
        )}
        {(admin || isFacilitator) && (
          <NavLink to="/topic-catalog" className={navLinkClass}>
            {t("nav.topics")}
          </NavLink>
        )}
        <NavLink to="/guide" className={navLinkClass}>
          {t("nav.guide")}
        </NavLink>
        {admin && (
          <NavLink to="/admin/users" className={navLinkClass}>
            {t("nav.users")}
          </NavLink>
        )}
      </div>

      <div style={{ flex: 1 }} />

      <div className="topnav-right">
        {admin && <span className="admin-badge">{t("nav.adminBadge")}</span>}
        {inboxLink}
        {bell}
        <div className="topnav-menu" ref={menuRef}>
          <button
            className="topnav-avatar-btn"
            onClick={() => setOpen((v) => !v)}
            aria-label={t("nav.accountMenu")}
          >
            {profilePictureUrl && !photoFailed ? (
              <img
                className="topnav-avatar"
                src={profilePictureUrl}
                alt=""
                onError={() => setPhotoFailed(true)}
              />
            ) : (
              <span className="topnav-avatar-placeholder" aria-hidden="true">
                {initials(displayName || "?")}
              </span>
            )}
            <span className="topnav-chevron">▾</span>
          </button>
          {open && (
            <div className="topnav-dropdown">
              {/* Always first, on every breakpoint - the wordmark already
                  links home, but this menu needs its own explicit way
                  back rather than relying on someone spotting that. */}
              <NavLink to="/" end className={navLinkClass} onClick={() => setOpen(false)}>
                {t("nav.home")}
              </NavLink>
              {/* Only visible below the breakpoint where .topnav-links itself
                  is hidden (see index.css) - the top bar is the primary nav
                  on desktop, this is mobile's only way to reach it. */}
              <div className="mobile-nav-links">
                <NavLink to="/chapters" end className={navLinkClass} onClick={() => setOpen(false)}>
                  {t("nav.groups")}
                </NavLink>
                {admin && (
                  <NavLink
                    to="/admin/meetings"
                    end
                    className={navLinkClass}
                    onClick={() => setOpen(false)}
                  >
                    {t("nav.upcomingMeetings")}
                  </NavLink>
                )}
                {admin && (
                  <NavLink
                    to="/admin/meetings/past"
                    className={navLinkClass}
                    onClick={() => setOpen(false)}
                  >
                    {t("nav.pastMeetings")}
                  </NavLink>
                )}
                {!admin && (
                  <NavLink
                    to="/meetings/mine"
                    className={navLinkClass}
                    onClick={() => setOpen(false)}
                  >
                    {t("nav.myMeetings")}
                  </NavLink>
                )}
                {(admin || isFacilitator) && (
                  <NavLink
                    to="/topic-catalog"
                    className={navLinkClass}
                    onClick={() => setOpen(false)}
                  >
                    {t("nav.topics")}
                  </NavLink>
                )}
                <NavLink to="/guide" className={navLinkClass} onClick={() => setOpen(false)}>
                  {t("nav.guide")}
                </NavLink>
                {admin && (
                  <NavLink
                    to="/admin/users"
                    className={navLinkClass}
                    onClick={() => setOpen(false)}
                  >
                    {t("nav.users")}
                  </NavLink>
                )}
                <span className="nav-section" />
              </div>

              <NavLink to="/profile" className={navLinkClass} onClick={() => setOpen(false)}>
                {t("nav.yourProfile")}
              </NavLink>
              <NavLink to="/notifications" className={navLinkClass} onClick={() => setOpen(false)}>
                {t("nav.notifications")}
              </NavLink>
              {/* Above the Admin section rather than at the very bottom: an
                  Admin's full menu runs taller than a phone screen, and Sign
                  out shouldn't need a scroll to find. */}
              <button onClick={() => void signOut()}>{t("profile.signOut")}</button>

              {admin && (
                <>
                  <span className="nav-section">{t("nav.adminSection")}</span>
                  <NavLink
                    to="/admin/analytics"
                    className={navLinkClass}
                    onClick={() => setOpen(false)}
                  >
                    {t("nav.analytics")}
                  </NavLink>
                  <NavLink
                    to="/admin/collation"
                    className={navLinkClass}
                    onClick={() => setOpen(false)}
                  >
                    {t("nav.collation")}
                  </NavLink>
                  <NavLink
                    to="/admin/audit-log"
                    className={navLinkClass}
                    onClick={() => setOpen(false)}
                  >
                    {t("nav.auditLog")}
                  </NavLink>
                  <NavLink
                    to="/admin/topic-suggestions"
                    className={navLinkClass}
                    onClick={() => setOpen(false)}
                  >
                    {t("nav.topicSuggestions")}
                  </NavLink>
                  <NavLink
                    to="/admin/feature-flags"
                    className={navLinkClass}
                    onClick={() => setOpen(false)}
                  >
                    {t("nav.featureFlags")}
                  </NavLink>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
