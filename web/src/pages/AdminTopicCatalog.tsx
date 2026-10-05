import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { decodeClaims, getIdToken, isAdmin as isAdminClaim } from "../lib/auth";
import { useFeatureFlags } from "../lib/useFeatureFlags";
import type { TopicCatalogEntry } from "../lib/types";
import { t } from "../i18n";

// A reusable library of discussion topics (name + description + an
// optional image and "Jump-Off Questions" - a few discussion-starters as
// free text) - distinct from the live weekly-topic publish/override flow
// (AdminWeeklyTopic.tsx, TopicBanner.tsx), which is about what's live
// *this* week. Admins and Facilitators only - App.tsx's
// RequireFacilitator keeps plain Members out, and the API refuses them
// (api/src/http/handler.ts's GET /topic-catalog). Only Admins can add to
// it (via NewTopicCatalogEntry.tsx).
type Lang = "en" | "es" | "fr";

function jumpOffFor(topic: TopicCatalogEntry, lang: Lang): string | null {
  if (lang === "es") return topic.jumpOffQuestionsEs;
  if (lang === "fr") return topic.jumpOffQuestionsFr;
  return topic.jumpOffQuestions;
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
      setSuggestError(err instanceof Error ? err.message : t("catalog.couldNotSuggest"));
    } finally {
      setSuggestBusy(false);
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <h2>{t("catalog.title")}</h2>
        <div style={{ display: "flex", gap: 10 }}>
          {flags.topicSuggestions && !suggestOpen && (
            <button className="btn outline" onClick={() => setSuggestOpen(true)}>
              {t("catalog.suggest")}
            </button>
          )}
          {admin && (
            <Link className="btn" to="/topic-catalog/new">
              {t("catalog.newTopic")}
            </Link>
          )}
        </div>
      </div>
      <p className="hint">
        {admin || isFacilitator ? t("catalog.introFull") : t("catalog.introRecent")}
      </p>

      {flags.topicSuggestions && suggestOpen && (
        <form
          className="inline-form"
          onSubmit={handleSuggest}
          style={{ flexDirection: "column", alignItems: "stretch", maxWidth: 420 }}
        >
          <input
            placeholder={t("topicForm.name")}
            value={suggestForm.name}
            onChange={(e) => setSuggestForm((f) => ({ ...f, name: e.target.value }))}
            required
          />
          <textarea
            placeholder={t("topicForm.description")}
            value={suggestForm.description}
            onChange={(e) => setSuggestForm((f) => ({ ...f, description: e.target.value }))}
            rows={3}
            required
          />
          <textarea
            placeholder={t("topicForm.jumpOffOptional")}
            value={suggestForm.jumpOffQuestions}
            onChange={(e) => setSuggestForm((f) => ({ ...f, jumpOffQuestions: e.target.value }))}
            rows={2}
          />
          <div style={{ display: "flex", gap: 10 }}>
            <button className="btn" type="submit" disabled={suggestBusy}>
              {suggestBusy ? t("catalog.submitting") : t("catalog.submitSuggestion")}
            </button>
            <button
              className="mute-btn"
              type="button"
              onClick={() => setSuggestOpen(false)}
              disabled={suggestBusy}
            >
              {t("common.cancel")}
            </button>
          </div>
          {suggestError && <p className="error">{suggestError}</p>}
        </form>
      )}
      {suggestDone && <p className="hint">{t("catalog.suggestThanks")}</p>}

      {error && <p className="error">{error}</p>}

      {!topics && <p className="loading">{t("common.loading")}</p>}
      {topics && (
        <ul className="chapter-list">
          {topics.map((topic) => (
            <li
              key={topic.slug}
              style={{ flexDirection: "column", alignItems: "flex-start", gap: 6 }}
            >
              <div style={{ display: "flex", gap: 12, alignItems: "flex-start", width: "100%" }}>
                {topic.imageUrl && (
                  <img
                    src={topic.imageUrl}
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
                    <strong>{topic.name}</strong>
                    {admin && (
                      <Link className="link-btn" to={`/topic-catalog/${topic.slug}/edit`}>
                        {t("common.edit")}
                      </Link>
                    )}
                  </div>
                  <div className="hint">{topic.description}</div>
                </div>
              </div>
              {(topic.jumpOffQuestionsEs || topic.jumpOffQuestionsFr) && (
                <div className="pill-row" style={{ margin: 0, gap: 6 }}>
                  <button
                    type="button"
                    className={`pill${(langBySlug[topic.slug] ?? "en") === "en" ? " active" : ""}`}
                    style={{ padding: "3px 10px", fontSize: 12 }}
                    onClick={() => setLangBySlug((s) => ({ ...s, [topic.slug]: "en" }))}
                  >
                    EN
                  </button>
                  {topic.jumpOffQuestionsEs && (
                    <button
                      type="button"
                      className={`pill${langBySlug[topic.slug] === "es" ? " active" : ""}`}
                      style={{ padding: "3px 10px", fontSize: 12 }}
                      onClick={() => setLangBySlug((s) => ({ ...s, [topic.slug]: "es" }))}
                    >
                      ES
                    </button>
                  )}
                  {topic.jumpOffQuestionsFr && (
                    <button
                      type="button"
                      className={`pill${langBySlug[topic.slug] === "fr" ? " active" : ""}`}
                      style={{ padding: "3px 10px", fontSize: 12 }}
                      onClick={() => setLangBySlug((s) => ({ ...s, [topic.slug]: "fr" }))}
                    >
                      FR
                    </button>
                  )}
                </div>
              )}
              {jumpOffFor(topic, langBySlug[topic.slug] ?? "en") && (
                <p style={{ fontSize: 13, whiteSpace: "pre-line", margin: 0 }}>
                  {jumpOffFor(topic, langBySlug[topic.slug] ?? "en")}
                </p>
              )}
            </li>
          ))}
          {topics.length === 0 && <li>{t("topic.noneInCatalog")}</li>}
        </ul>
      )}
    </div>
  );
}
