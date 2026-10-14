import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { decodeClaims, getIdToken, isAdmin as isAdminClaim } from "../lib/auth";
import type { TopicCatalogEntry } from "../lib/types";
import { locale, t } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

// A reusable library of discussion topics (name + an
// optional image and "Jump-Off Questions" - a few discussion-starters as
// free text) - distinct from the live weekly-topic publish/override flow
// (AdminWeeklyTopic.tsx, TopicBanner.tsx), which is about what's live
// *this* week. Admins and Facilitators only - App.tsx's
// RequireFacilitator keeps plain Members out, and the API refuses them
// (api/src/http/handler.ts's GET /topic-catalog). Both can add to it
// directly (via NewTopicCatalogEntry.tsx) - nobody who ever sees this
// page needs the suggest-and-get-approved flow that used to sit here, so
// there isn't one.
type Lang = "en" | "es" | "fr";

function jumpOffFor(topic: TopicCatalogEntry, lang: Lang): string | null {
  if (lang === "es") return topic.jumpOffQuestionsEs;
  if (lang === "fr") return topic.jumpOffQuestionsFr;
  return topic.jumpOffQuestions;
}

function formatFeaturedDate(iso: string): string {
  return new Date(iso).toLocaleDateString(locale(), {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function AdminTopicCatalog() {
  const token = getIdToken();
  const admin = token ? isAdminClaim(decodeClaims(token)) : false;

  const [isFacilitator, setIsFacilitator] = useState(false);
  const [topics, setTopics] = useState<TopicCatalogEntry[] | null>(null);
  const [langBySlug, setLangBySlug] = useState<Record<string, Lang>>({});
  const [nameFilter, setNameFilter] = useState("");
  const [error, setError] = useState<string | null>(null);

  usePageLoading(!topics && !error);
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

  const canEdit = admin || isFacilitator;

  const visible = useMemo(() => {
    if (!topics) return topics;
    const query = nameFilter.trim().toLowerCase();
    return query ? topics.filter((tp) => tp.name.toLowerCase().includes(query)) : topics;
  }, [topics, nameFilter]);

  return (
    <div className="page">
      <div className="page-header">
        <h2>{t("catalog.title")}</h2>
        {canEdit && (
          <Link className="btn" to="/topic-catalog/new">
            {t("catalog.newTopic")}
          </Link>
        )}
      </div>
      <p className="hint">{t("catalog.introFull")}</p>

      <div className="filter-bar">
        <input
          placeholder={t("catalog.filterByName")}
          value={nameFilter}
          onChange={(e) => setNameFilter(e.target.value)}
        />
      </div>

      {error && <p className="error">{error}</p>}

      {!visible && <p className="loading">{t("common.loading")}</p>}
      {visible && (
        <ul className="chapter-list">
          {visible.map((topic) => (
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
                    {canEdit && (
                      <Link className="link-btn" to={`/topic-catalog/${topic.slug}/edit`}>
                        {t("common.edit")}
                      </Link>
                    )}
                  </div>
                  <p className="muted" style={{ fontSize: 12, margin: "2px 0 0" }}>
                    {topic.lastFeaturedAt
                      ? t("catalog.lastFeatured", {
                          date: formatFeaturedDate(topic.lastFeaturedAt),
                        })
                      : t("catalog.neverFeatured")}
                  </p>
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
                <p className="text-sm" style={{ whiteSpace: "pre-line", margin: 0 }}>
                  {jumpOffFor(topic, langBySlug[topic.slug] ?? "en")}
                </p>
              )}
            </li>
          ))}
          {visible.length === 0 && (
            <li>{nameFilter.trim() ? t("catalog.noMatch") : t("topic.noneInCatalog")}</li>
          )}
        </ul>
      )}
    </div>
  );
}
