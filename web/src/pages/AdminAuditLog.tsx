import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { AuditLogEntry } from "../lib/types";

export function AdminAuditLog() {
  const [entries, setEntries] = useState<AuditLogEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .listAuditLog()
      .then((page) => setEntries(page.entries))
      .catch((err: unknown) => setError(String(err)));
  }, []);

  return (
    <div className="page">
      <h2>Audit Log</h2>
      <p style={{ color: "var(--muted)", fontSize: 13 }}>
        Admin/Leader actions only &mdash; visible to Admins only (see docs/SPEC.md).
      </p>
      {error && <p className="error">{error}</p>}
      {!entries && !error && <p>Loading&hellip;</p>}
      {entries && (
        <ul className="chapter-list">
          {entries.map((entry) => (
            <li key={entry.id}>
              <span>
                <strong>{entry.action}</strong> on {entry.target} by {entry.actorId}
              </span>
              <span className="distance">{new Date(entry.at).toLocaleString()}</span>
            </li>
          ))}
          {entries.length === 0 && <li>No audit entries yet.</li>}
        </ul>
      )}
    </div>
  );
}
