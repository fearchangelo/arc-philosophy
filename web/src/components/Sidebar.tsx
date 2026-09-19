import { Link } from "react-router-dom";
import { Wordmark } from "./Wordmark";
import { getIdToken, decodeClaims, isAdmin, logoutUrl } from "../lib/auth";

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
      <div>
        <Link to="/chapters" style={{ textDecoration: "none" }}>
          <Wordmark />
        </Link>
        {admin && <span className="admin-badge">Admin</span>}
      </div>

      <nav>
        <Link to="/chapters">Chapters</Link>
        <Link to="/topic-catalog">Topics</Link>

        {admin && (
          <>
            <span className="nav-section">Admin</span>
            <Link to="/chapters/new">New Chapter</Link>
            <Link to="/admin/weekly-topic">Weekly Topic</Link>
            <Link to="/admin/meeting-history">Meeting History</Link>
            <Link to="/admin/analytics">Analytics</Link>
            <Link to="/admin/collation">Collation</Link>
            <Link to="/admin/audit-log">Audit Log</Link>
          </>
        )}
      </nav>

      <button className="btn outline sign-out-btn" onClick={() => (window.location.href = logoutUrl())}>
        Sign out
      </button>
    </aside>
  );
}
