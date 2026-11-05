import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { FilterSummary } from "../components/FilterSummary";
import type { AuditLogEntry } from "../lib/types";
import { locale, t } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

type LogName = "audit" | "activity";

export function AdminAuditLog() {
  const [log, setLog] = useState<LogName>("audit");
  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Which log the latest request is for - a tab switch makes any page
  // still in flight for the other one stale.
  const logRef = useRef(log);

  async function loadMore(from = cursor, which = log) {
    setLoading(true);
    setError(null);
    try {
      const page = await api.listAuditLog(from, which);
      if (which !== logRef.current) return;
      setEntries((prev) => [...prev, ...page.entries]);
      setCursor(page.nextCursor);
      if (!page.nextCursor || page.entries.length === 0) setDone(true);
    } catch (err) {
      if (which === logRef.current) {
        setError(err instanceof Error ? err.message : t("audit.couldNotLoad"));
      }
    } finally {
      if (which === logRef.current) setLoading(false);
    }
  }

  function switchLog(next: LogName) {
    if (next === log) return;
    logRef.current = next;
    setLog(next);
    setEntries([]);
    setCursor(undefined);
    setDone(false);
    loadMore(undefined, next);
  }

  usePageLoading(!done && entries.length === 0 && !error);
  useEffect(() => {
    loadMore();
    // Runs once on mount; subsequent pages are fetched via the button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Matches against everything shown - raw ids as well as the resolved
  // names/emails - so pasting a uuid or typing an email both work.
  const needle = filter.trim().toLowerCase();
  const visible = needle
    ? entries.filter((e) =>
        [
          e.action,
          e.actorId,
          e.actor.name,
          e.actor.email,
          e.target,
          ...e.targetParts.map((p) => p.label),
        ].some((field) => field?.toLowerCase().includes(needle)),
      )
    : entries;

  return (
    <div className="page">
      <h2>{t("nav.auditLog")}</h2>
      <div className="pill-row" role="tablist">
        {(["audit", "activity"] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={log === k}
            className={`pill${log === k ? " active" : ""}`}
            style={{ cursor: "pointer" }}
            onClick={() => switchLog(k)}
          >
            {k === "audit" ? t("audit.tabAudit") : t("audit.tabActivity")}
          </button>
        ))}
      </div>
      <p className="hint">{log === "audit" ? t("audit.intro") : t("audit.activityIntro")}</p>
      <input
        placeholder={t("audit.filterPlaceholder")}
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
        noun={done ? t("filter.entries") : t("audit.entriesSoFar")}
      />
      <ul className="chapter-list audit-list">
        {visible.map((entry) => (
          <li key={entry.id}>
            <div className="audit-entry">
              <div className="audit-entry-head">
                <strong>{entry.action}</strong>
                <span className="distance">{new Date(entry.at).toLocaleString(locale())}</span>
              </div>
              <div>
                <span className="audit-label">{t("audit.actor")}</span>
                {entry.actor.name ?? t("audit.unknownUser")}
                {entry.actor.email && <> &lt;{entry.actor.email}&gt;</>}{" "}
                <code className="audit-id">{entry.actorId}</code>
              </div>
              <div>
                <span className="audit-label">{t("audit.target")}</span>
                {entry.targetParts.map((part, i) => (
                  <span key={i}>
                    {i > 0 && " · "}
                    {part.label && (
                      <>
                        {part.kind === "chapter" ? `${t("group.group")} ` : ""}
                        {part.label}{" "}
                      </>
                    )}
                    {part.kind === "text" && !part.label ? (
                      part.value
                    ) : (
                      <code className="audit-id">{part.value}</code>
                    )}
                  </span>
                ))}
              </div>
            </div>
          </li>
        ))}
        {visible.length === 0 && <li>{loading ? t("common.loading") : t("audit.noMatch")}</li>}
      </ul>
      {!done && (
        <button
          className="btn outline"
          onClick={() => loadMore()}
          disabled={loading}
          style={{ marginTop: 12 }}
        >
          {loading ? t("common.loading") : t("audit.loadMore")}
        </button>
      )}
    </div>
  );
}
