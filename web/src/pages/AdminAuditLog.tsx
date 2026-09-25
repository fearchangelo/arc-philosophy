import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { FilterSummary } from "../components/FilterSummary";
import type { AuditLogEntry } from "../lib/types";

export function AdminAuditLog() {
  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function loadMore() {
    setLoading(true);
    setError(null);
    try {
      const page = await api.listAuditLog(cursor);
      setEntries((prev) => [...prev, ...page.entries]);
      setCursor(page.nextCursor);
      if (!page.nextCursor || page.entries.length === 0) setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load audit log");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadMore();
    // Runs once on mount; subsequent pages are fetched via the button.
  }, []);

  const visible = filter
    ? entries.filter(
        (e) =>
          e.action.toLowerCase().includes(filter.toLowerCase()) ||
          e.actorId.toLowerCase().includes(filter.toLowerCase()) ||
          e.target.toLowerCase().includes(filter.toLowerCase()),
      )
    : entries;

  return (
    <div className="page">
      <h2>Audit Log</h2>
      <p className="hint">
        Admin/Facilitator actions only &mdash; visible to Admins only (see docs/SPEC.md).
      </p>
      <input
        placeholder="Filter by action, actor, or target (loaded entries only)"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        style={{
          width: "100%",
          padding: "11px 14px",
          border: "1px solid var(--line-strong)",
          borderRadius: "var(--radius-sm)",
          background: "var(--surface)",
          marginBottom: 20,
        }}
      />
      {error && <p className="error">{error}</p>}
      <FilterSummary
        shown={visible.length}
        total={entries.length}
        active={filter.trim() !== ""}
        onClear={() => setFilter("")}
        noun={done ? "entries" : "entries loaded so far"}
      />
      <ul className="chapter-list">
        {visible.map((entry) => (
          <li key={entry.id}>
            <span>
              <strong>{entry.action}</strong> on {entry.target} by {entry.actorId}
            </span>
            <span className="distance">{new Date(entry.at).toLocaleString()}</span>
          </li>
        ))}
        {visible.length === 0 && <li>{loading ? "Loading…" : "No matching audit entries."}</li>}
      </ul>
      {!done && (
        <button className="btn outline" onClick={loadMore} disabled={loading} style={{ marginTop: 12 }}>
          {loading ? "Loading…" : "Load more"}
        </button>
      )}
    </div>
  );
}
