import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { decodeClaims, getIdToken, isAdmin as isAdminClaim } from "../lib/auth";
import { useFeatureFlags } from "../lib/useFeatureFlags";
import type { TopicCatalogEntry } from "../lib/types";

// A reusable library of discussion topics (name + description + an
// optional image and "Jump-Off Questions" - a few discussion-starters as
// free text) - distinct from the live weekly-topic publish/override flow
// (AdminWeeklyTopic.tsx, TopicBanner.tsx), which is about what's live
// *this* week. App Notes: the full library is Admin/Facilitator-only - a
// plain Member's GET only ever returns the last 5 (api/src/http/
// handler.ts's GET /topic-catalog), so this same page just renders
// however much of it the caller's response actually contains. Only
// Admins can add to it (via NewTopicCatalogEntry.tsx).
type Lang = "en" | "es" | "fr";

function jumpOffFor(t: TopicCatalogEntry, lang: Lang): string | null {
  if (lang === "es") return t.jumpOffQuestionsEs;
  if (lang === "fr") return t.jumpOffQuestionsFr;
  return t.jumpOffQuestions;
}

export function AdminTopicCatalog() {
  const token = getIdToken();
  const admin = token ? isAdminClaim(decodeClaims(token)) : false;
  const flags = useFeatureFlags();

  const [isFacilitator, setIsFacilitator] = useState(false);
  const [topics, setTopics] = useState<TopicCatalogEntry[] | null>(null);
  const [langBySlug, setLangBySlug] = useState<Record<string, Lang>>({});
  const [error, setError] = useState<string | null>(null);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestForm, setSuggestForm] = useState({
    name: "",
    description: "",
    jumpOffQuestions: "",
  });
  const [suggestBusy, setSuggestBusy] = useState(false);
  const [suggestDone, setSuggestDone] = useState(false);
  const [suggestError, setSuggestError] = useState<string | null>(null);

  useEffect(() => {
    api
      .listTopicCatalog()
      .then(setTopics)
      .catch((err: unknown) => setError(String(err)));
    api
      .getMyLeaderships()
      .then((ids) => setIsFacilitator(ids.length > 0))
      .catch(() => {});
  }, []);

  async function handleSuggest(e: React.FormEvent) {
    e.preventDefault();
    setSuggestBusy(true);
    setSuggestError(null);
    try {
      await api.suggestTopic(
        suggestForm.name,
        suggestForm.description,
        suggestForm.jumpOffQuestions || undefined,
      );
      setSuggestForm({ name: "", description: "", jumpOffQuestions: "" });
      setSuggestOpen(false);
      setSuggestDone(true);
    } catch (err) {
      setSuggestError(err instanceof Error ? err.message : "Could not submit this suggestion");
    } finally {
      setSuggestBusy(false);
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <h2>Topic Catalog</h2>
        <div style={{ display: "flex", gap: 10 }}>
          {flags.topicSuggestions && !suggestOpen && (
            <button className="btn outline" onClick={() => setSuggestOpen(true)}>
              + Suggest a Topic
            </button>
          )}
          {admin && (
            <Link className="btn" to="/topic-catalog/new">
              + New Topic
            </Link>
          )}
        </div>
      </div>
      <p className="hint">
        {admin || isFacilitator
          ? "A shared library of discussion topics - pick from these (or add your own) when setting the weekly topic or a group override."
          : "Our 5 most recent topics, for inspiration. Facilitators can browse the full library."}
      </p>

      {flags.topicSuggestions && suggestOpen && (
        <form
          className="inline-form"
          onSubmit={handleSuggest}
          style={{ flexDirection: "column", alignItems: "stretch", maxWidth: 420 }}
        >
          <input
            placeholder="Topic name"
            value={suggestForm.name}
            onChange={(e) => setSuggestForm((f) => ({ ...f, name: e.target.value }))}
            required
          />
          <textarea
            placeholder="Description"
            value={suggestForm.description}
            onChange={(e) => setSuggestForm((f) => ({ ...f, description: e.target.value }))}
            rows={3}
            required
          />
          <textarea
            placeholder="Jump-off questions (optional)"
            value={suggestForm.jumpOffQuestions}
            onChange={(e) => setSuggestForm((f) => ({ ...f, jumpOffQuestions: e.target.value }))}
            rows={2}
          />
          <div style={{ display: "flex", gap: 10 }}>
            <button className="btn" type="submit" disabled={suggestBusy}>
              {suggestBusy ? "Submitting…" : "Submit Suggestion"}
            </button>
            <button
              className="mute-btn"
              type="button"
              onClick={() => setSuggestOpen(false)}
              disabled={suggestBusy}
            >
              Cancel
            </button>
          </div>
          {suggestError && <p className="error">{suggestError}</p>}
        </form>
      )}
      {suggestDone && <p className="hint">Thanks! An admin will review your suggestion.</p>}

      {error && <p className="error">{error}</p>}

      {!topics && <p className="loading">Loading&hellip;</p>}
      {topics && (
        <ul className="chapter-list">
          {topics.map((t) => (
            <li key={t.slug} style={{ flexDirection: "column", alignItems: "flex-start", gap: 6 }}>
              <div style={{ display: "flex", gap: 12, alignItems: "flex-start", width: "100%" }}>
                {t.imageUrl && (
                  <img
                    src={t.imageUrl}
                    alt=""
                    style={{
                      width: 56,
                      height: 56,
                      objectFit: "cover",
                      borderRadius: "var(--radius-sm)",
                      flexShrink: 0,
                    }}
                  />
                )}
                <div style={{ flex: 1 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                    <strong>{t.name}</strong>
                    {admin && (
                      <Link className="link-btn" to={`/topic-catalog/${t.slug}/edit`}>
                        Edit
                      </Link>
                    )}
                  </div>
                  <div className="hint">{t.description}</div>
                </div>
              </div>
              {(t.jumpOffQuestionsEs || t.jumpOffQuestionsFr) && (
                <div className="pill-row" style={{ margin: 0, gap: 6 }}>
                  <button
                    type="button"
                    className={`pill${(langBySlug[t.slug] ?? "en") === "en" ? " active" : ""}`}
                    style={{ padding: "3px 10px", fontSize: 12 }}
                    onClick={() => setLangBySlug((s) => ({ ...s, [t.slug]: "en" }))}
                  >
                    EN
                  </button>
                  {t.jumpOffQuestionsEs && (
                    <button
                      type="button"
                      className={`pill${langBySlug[t.slug] === "es" ? " active" : ""}`}
                      style={{ padding: "3px 10px", fontSize: 12 }}
                      onClick={() => setLangBySlug((s) => ({ ...s, [t.slug]: "es" }))}
                    >
                      ES
                    </button>
                  )}
                  {t.jumpOffQuestionsFr && (
                    <button
                      type="button"
                      className={`pill${langBySlug[t.slug] === "fr" ? " active" : ""}`}
                      style={{ padding: "3px 10px", fontSize: 12 }}
                      onClick={() => setLangBySlug((s) => ({ ...s, [t.slug]: "fr" }))}
                    >
                      FR
                    </button>
                  )}
                </div>
              )}
              {jumpOffFor(t, langBySlug[t.slug] ?? "en") && (
                <p style={{ fontSize: 13, whiteSpace: "pre-line", margin: 0 }}>
                  {jumpOffFor(t, langBySlug[t.slug] ?? "en")}
                </p>
              )}
            </li>
          ))}
          {topics.length === 0 && <li>No topics in the catalog yet.</li>}
        </ul>
      )}
    </div>
  );
}
