import { Link, NavLink } from "react-router-dom";
import { Wordmark } from "./Wordmark";
import { getIdToken, decodeClaims, isAdmin, logoutUrl } from "../lib/auth";

// react-router-dom v6's NavLink doesn't apply an "active" class string on
// its own - it hands back an isActive flag via a className function, which
// this wires up so index.css's `.sidebar nav a.active` rule actually fires.
function navLinkClass({ isActive }: { isActive: boolean }): string {
  return isActive ? "active" : "";
}

// A persistent sidebar (not a top bar) so every available screen is
// visible at a glance, rather than hidden behind a horizontally-wrapping
// nav - collapses to a horizontal bar on narrow screens (see index.css's
// .sidebar media query) since a full-height side column doesn't fit there.
export function Sidebar() {
  const token = getIdToken();
  const admin = token ? isAdmin(decodeClaims(token)) : false;

  if (!token) return null;

  return (
    <aside className="sidebar">
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <Link to="/chapters" style={{ textDecoration: "none" }}>
          <Wordmark />
        </Link>
        {admin && <span className="admin-badge">Admin</span>}
      </div>

      <nav>
        <NavLink to="/chapters" end className={navLinkClass}>
          Chapters
        </NavLink>
        <NavLink to="/profile" className={navLinkClass}>
          Your Profile
        </NavLink>
        <NavLink to="/topic-catalog" className={navLinkClass}>
          Topics
        </NavLink>

        {admin && (
          <>
            <span className="nav-section">Admin</span>
            <NavLink to="/chapters/new" className={navLinkClass}>
              New Chapter
            </NavLink>
            <NavLink to="/admin/weekly-topic" className={navLinkClass}>
              Weekly Topic
            </NavLink>
            <NavLink to="/admin/meeting-history" className={navLinkClass}>
              Meeting History
            </NavLink>
            <NavLink to="/admin/analytics" className={navLinkClass}>
              Analytics
            </NavLink>
            <NavLink to="/admin/collation" className={navLinkClass}>
              Collation
            </NavLink>
            <NavLink to="/admin/audit-log" className={navLinkClass}>
              Audit Log
            </NavLink>
          </>
        )}
      </nav>

      <button className="btn outline sign-out-btn" onClick={() => (window.location.href = logoutUrl())}>
        Sign out
      </button>
    </aside>
  );
}
