import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { useFeatureFlags } from "../lib/useFeatureFlags";
import type { TopicSuggestion } from "../lib/types";
import { t, Trans } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

// Admin-only (see NewChapter.tsx's comment). Approving creates a real
// TopicCatalogEntry (topic-catalog/repo.ts) any Leader can then pick from
// - see handler.ts's PUT /admin/topic-suggestions/{id}/approve.
export function AdminTopicSuggestions() {
  const flags = useFeatureFlags();
  const [suggestions, setSuggestions] = useState<TopicSuggestion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  usePageLoading(!suggestions && !error);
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
      setError(err instanceof Error ? err.message : t("suggestions.couldNotApprove"));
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
      setError(err instanceof Error ? err.message : t("suggestions.couldNotReject"));
    } finally {
      setBusyId(null);
    }
  }

  if (!flags.topicSuggestions) {
    return (
      <div className="page">
        <h2>{t("nav.topicSuggestions")}</h2>
        <p className="muted">
          <Trans
            k="suggestions.off"
            values={{ flags: <Link to="/admin/feature-flags">{t("nav.featureFlags")}</Link> }}
          />
        </p>
      </div>
    );
  }

  const pending = suggestions?.filter((s) => s.status === "pending") ?? [];
  const decided = suggestions?.filter((s) => s.status !== "pending") ?? [];

  return (
    <div className="page">
      <h2>{t("nav.topicSuggestions")}</h2>
      {error && <p className="error">{error}</p>}
      {!suggestions && !error && <p className="loading">{t("common.loading")}</p>}

      {suggestions && (
        <>
          <h3>{t("suggestions.pending", { count: pending.length })}</h3>
          {pending.length === 0 && <p className="muted">{t("suggestions.nothingPending")}</p>}
          {pending.length > 0 && (
            <ul className="chapter-list" style={{ marginBottom: 32 }}>
              {pending.map((s) => (
                <li
                  key={s.id}
                  style={{ flexDirection: "column", alignItems: "flex-start", gap: 6 }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      width: "100%",
                      gap: 12,
                    }}
                  >
                    <strong>{s.name}</strong>
                    <span className="distance">
                      {t("suggestions.suggestedBy", { name: s.suggestedByName })}
                    </span>
                  </div>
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
                      {t("suggestions.approve")}
                    </button>
                    <button
                      className="text-btn"
                      style={{ color: "var(--danger)" }}
                      disabled={busyId === s.id}
                      onClick={() => handleReject(s.id)}
                    >
                      {t("suggestions.reject")}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {decided.length > 0 && (
            <>
              <h3>{t("suggestions.decided", { count: decided.length })}</h3>
              <ul className="chapter-list">
                {decided.map((s) => (
                  <li key={s.id}>
                    <span>{s.name}</span>
                    <span className="distance">
                      {s.status === "approved"
                        ? t("suggestions.approved")
                        : t("suggestions.rejected")}{" "}
                      &middot; {s.suggestedByName}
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
