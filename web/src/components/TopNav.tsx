import { useEffect, useRef, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { api, PROFILE_UPDATED_EVENT } from "../lib/api";
import { getIdToken, decodeClaims, isAdmin } from "../lib/auth";
import { initials } from "../lib/initials";
import { signOut } from "../lib/signOut";
import { BottomNav } from "./BottomNav";
import { Wordmark } from "./Wordmark";

// Remembered per user on this device, so a returning Facilitator doesn't
// get a flash of the Member-only bottom bar (or a Member a flash of the
// full top nav) while getMyLeaderships() loads. Only a hint - the fresh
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
  const token = getIdToken();
  const claims = token ? decodeClaims(token) : null;
  const admin = claims ? isAdmin(claims) : false;
  const sub = claims?.sub ?? "";
  const [open, setOpen] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [profilePictureUrl, setProfilePictureUrl] = useState<string | null>(null);
  // A photo URL that fails to load falls back to the initials circle
  // instead of a broken image. Reset whenever the URL changes.
  const [photoFailed, setPhotoFailed] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  // A Facilitator leads at least one chapter (independent of the Admin
  // tier) - same check AdminTopicCatalog.tsx uses to gate the full topic
  // catalog server-side. Nav-level equivalent here: a plain Member (no
  // leadership anywhere) doesn't get a "Topics" link at all, rather than
  // one that only ever shows them the last 5 entries. null until known -
  // it also decides between the two nav layouts below.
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
    if (!token) return;
    // Fetched once on mount, not polled - see Notifications.tsx's header
    // comment for why near-real-time delivery isn't the point here.
    api
      .listNotifications()
      .then((list) => setUnreadCount(list.filter((n) => !n.read).length))
      .catch(() => {});
  }, [token]);

  useEffect(() => {
    if (!token || admin) return;
    api
      .getMyLeaderships()
      .then((ids) => {
        setIsFacilitator(ids.length > 0);
        cacheFacilitator(sub, ids.length > 0);
      })
      // Can't tell - fall back to the Member layout rather than leave
      // the user with no navigation at all.
      .catch(() => setIsFacilitator((v) => v ?? false));
  }, [token, admin, sub]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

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

  const bell = (
    <Link to="/notifications" className="topnav-bell" aria-label="Notifications">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 2a1 1 0 0 1 1 1v1.06A7.002 7.002 0 0 1 19 11v4.28l1.7 2.55a1 1 0 0 1-.83 1.55H4.13a1 1 0 0 1-.83-1.55L5 15.28V11a7.002 7.002 0 0 1 6-6.94V3a1 1 0 0 1 1-1Zm0 20a2.5 2.5 0 0 1-2.45-2h4.9A2.5 2.5 0 0 1 12 22Z" />
      </svg>
      {unreadCount > 0 && (
        <span className="topnav-bell-badge">{unreadCount > 9 ? "9+" : unreadCount}</span>
      )}
    </Link>
  );

  // A plain Member (not an Admin, leads no chapter): the top bar keeps
  // only the wordmark and the bell, and BottomNav.tsx carries all the
  // navigation. Sign out lives on Profile.tsx; the Guide is a button on
  // Home.tsx. While the Facilitator check is still unknown (null) the
  // bar shows just this much too, without the tab bar, until it lands.
  if (!admin && isFacilitator !== true) {
    return (
      <>
        <header className="topnav">
          <Link to="/" style={{ textDecoration: "none" }}>
            <Wordmark />
          </Link>
          <div className="topnav-right">{bell}</div>
        </header>
        {isFacilitator === false && <BottomNav />}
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
          Groups
        </NavLink>
        {admin && (
          <NavLink to="/admin/meetings" end className={navLinkClass}>
            Upcoming Meetings
          </NavLink>
        )}
        {admin && (
          <NavLink to="/admin/meetings/past" className={navLinkClass}>
            Past Meetings
          </NavLink>
        )}
        {!admin && (
          <NavLink to="/meetings/mine" className={navLinkClass}>
            My Meetings
          </NavLink>
        )}
        {(admin || isFacilitator) && (
          <NavLink to="/topic-catalog" className={navLinkClass}>
            Topics
          </NavLink>
        )}
        <NavLink to="/guide" className={navLinkClass}>
          Guide
        </NavLink>
        {admin && (
          <NavLink to="/admin/users" className={navLinkClass}>
            Users
          </NavLink>
        )}
      </div>

      <div style={{ flex: 1 }} />

      <div className="topnav-right">
        {admin && <span className="admin-badge">Admin</span>}
        {bell}
        <div className="topnav-menu" ref={menuRef}>
          <button
            className="topnav-avatar-btn"
            onClick={() => setOpen((v) => !v)}
            aria-label="Account menu"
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
                Home
              </NavLink>
              {/* Only visible below the breakpoint where .topnav-links itself
                  is hidden (see index.css) - the top bar is the primary nav
                  on desktop, this is mobile's only way to reach it. */}
              <div className="mobile-nav-links">
                <NavLink to="/chapters" end className={navLinkClass} onClick={() => setOpen(false)}>
                  Groups
                </NavLink>
                {admin && (
                  <NavLink
                    to="/admin/meetings"
                    end
                    className={navLinkClass}
                    onClick={() => setOpen(false)}
                  >
                    Upcoming Meetings
                  </NavLink>
                )}
                {admin && (
                  <NavLink
                    to="/admin/meetings/past"
                    className={navLinkClass}
                    onClick={() => setOpen(false)}
                  >
                    Past Meetings
                  </NavLink>
                )}
                {!admin && (
                  <NavLink
                    to="/meetings/mine"
                    className={navLinkClass}
                    onClick={() => setOpen(false)}
                  >
                    My Meetings
                  </NavLink>
                )}
                {(admin || isFacilitator) && (
                  <NavLink
                    to="/topic-catalog"
                    className={navLinkClass}
                    onClick={() => setOpen(false)}
                  >
                    Topics
                  </NavLink>
                )}
                <NavLink to="/guide" className={navLinkClass} onClick={() => setOpen(false)}>
                  Guide
                </NavLink>
                {admin && (
                  <NavLink
                    to="/admin/users"
                    className={navLinkClass}
                    onClick={() => setOpen(false)}
                  >
                    Users
                  </NavLink>
                )}
                <span className="nav-section" />
              </div>

              <NavLink to="/profile" className={navLinkClass} onClick={() => setOpen(false)}>
                Your Profile
              </NavLink>
              <NavLink to="/notifications" className={navLinkClass} onClick={() => setOpen(false)}>
                Notifications
              </NavLink>
              {/* Above the Admin section rather than at the very bottom: an
                  Admin's full menu runs taller than a phone screen, and Sign
                  out shouldn't need a scroll to find. */}
              <button onClick={() => void signOut()}>Sign out</button>

              {admin && (
                <>
                  <span className="nav-section">Admin</span>
                  <NavLink
                    to="/admin/analytics"
                    className={navLinkClass}
                    onClick={() => setOpen(false)}
                  >
                    Analytics
                  </NavLink>
                  <NavLink
                    to="/admin/collation"
                    className={navLinkClass}
                    onClick={() => setOpen(false)}
                  >
                    Collation
                  </NavLink>
                  <NavLink
                    to="/admin/audit-log"
                    className={navLinkClass}
                    onClick={() => setOpen(false)}
                  >
                    Audit Log
                  </NavLink>
                  <NavLink
                    to="/admin/topic-suggestions"
                    className={navLinkClass}
                    onClick={() => setOpen(false)}
                  >
                    Topic Suggestions
                  </NavLink>
                  <NavLink
                    to="/admin/feature-flags"
                    className={navLinkClass}
                    onClick={() => setOpen(false)}
                  >
                    Feature Flags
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
