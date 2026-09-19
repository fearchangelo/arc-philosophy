import { Link } from "react-router-dom";
import { Wordmark } from "./Wordmark";
import { getIdToken, decodeClaims, isAdmin, logoutUrl } from "../lib/auth";

export function Header() {
  const token = getIdToken();
  const admin = token ? isAdmin(decodeClaims(token)) : false;

  return (
    <header className="header">
      <Link to="/chapters" style={{ textDecoration: "none" }}>
        <Wordmark />
      </Link>
      {token && (
        <nav>
          <Link to="/chapters">Chapters</Link>
          <Link to="/topic-catalog">Topics</Link>
          {admin && <Link to="/chapters/new">New Chapter</Link>}
          {admin && <Link to="/admin/weekly-topic">Weekly Topic</Link>}
          {admin && <Link to="/admin/analytics">Analytics</Link>}
          {admin && <Link to="/admin/collation">Collation</Link>}
          {admin && <Link to="/admin/audit-log">Audit Log</Link>}
          <button onClick={() => (window.location.href = logoutUrl())}>Sign out</button>
        </nav>
      )}
    </header>
  );
}
