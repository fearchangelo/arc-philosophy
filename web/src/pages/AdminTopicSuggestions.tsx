import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { useFeatureFlags } from "../lib/useFeatureFlags";
import type { TopicSuggestion } from "../lib/types";

// Admin-only (see NewChapter.tsx's comment). Approving creates a real
// TopicCatalogEntry (topic-catalog/repo.ts) any Leader can then pick from
// - see handler.ts's PUT /admin/topic-suggestions/{id}/approve.
export function AdminTopicSuggestions() {
  const flags = useFeatureFlags();
  const [suggestions, setSuggestions] = useState<TopicSuggestion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!flags.topicSuggestions) return;
    api
      .listTopicSuggestions()
      .then(setSuggestions)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [flags.topicSuggestions]);

  async function handleApprove(id: string) {
    setBusyId(id);
    setError(null);
    try {
      const updated = await api.approveTopicSuggestion(id);
      setSuggestions((prev) => prev?.map((s) => (s.id === id ? updated : s)) ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not approve this suggestion");
    } finally {
      setBusyId(null);
    }
  }

  async function handleReject(id: string) {
    setBusyId(id);
    setError(null);
    try {
      const updated = await api.rejectTopicSuggestion(id);
      setSuggestions((prev) => prev?.map((s) => (s.id === id ? updated : s)) ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reject this suggestion");
    } finally {
      setBusyId(null);
    }
  }

  if (!flags.topicSuggestions) {
    return (
      <div className="page">
        <h2>Topic Suggestions</h2>
        <p className="muted">
          This feature is currently off. Turn it on from{" "}
          <Link to="/admin/feature-flags">Feature Flags</Link> to review suggestions.
        </p>
      </div>
    );
  }

  const pending = suggestions?.filter((s) => s.status === "pending") ?? [];
  const decided = suggestions?.filter((s) => s.status !== "pending") ?? [];

  return (
    <div className="page">
      <h2>Topic Suggestions</h2>
      {error && <p className="error">{error}</p>}
      {!suggestions && !error && <p className="loading">Loading&hellip;</p>}

      {suggestions && (
        <>
          <h3>Pending ({pending.length})</h3>
          {pending.length === 0 && <p className="muted">Nothing waiting on a decision.</p>}
          {pending.length > 0 && (
            <ul className="chapter-list" style={{ marginBottom: 32 }}>
              {pending.map((s) => (
                <li key={s.id} style={{ flexDirection: "column", alignItems: "flex-start", gap: 6 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", width: "100%", gap: 12 }}>
                    <strong>{s.name}</strong>
                    <span className="distance">Suggested by {s.suggestedByName}</span>
                  </div>
                  <p style={{ margin: 0 }}>{s.description}</p>
                  {s.jumpOffQuestions && (
                    <p className="hint" style={{ whiteSpace: "pre-line", margin: 0 }}>
                      {s.jumpOffQuestions}
                    </p>
                  )}
                  <div style={{ display: "flex", gap: 10, marginTop: 6 }}>
                    <button
                      className="btn outline"
                      disabled={busyId === s.id}
                      onClick={() => handleApprove(s.id)}
                    >
                      Approve
                    </button>
                    <button
                      className="mute-btn"
                      style={{ color: "var(--danger)" }}
                      disabled={busyId === s.id}
                      onClick={() => handleReject(s.id)}
                    >
                      Reject
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {decided.length > 0 && (
            <>
              <h3>Decided ({decided.length})</h3>
              <ul className="chapter-list">
                {decided.map((s) => (
                  <li key={s.id}>
                    <span>{s.name}</span>
                    <span className="distance">
                      {s.status === "approved" ? "Approved" : "Rejected"} &middot; {s.suggestedByName}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </div>
  );
}
