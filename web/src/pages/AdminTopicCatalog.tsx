import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { decodeClaims, getIdToken, isAdmin as isAdminClaim } from "../lib/auth";
import type { TopicCatalogEntry } from "../lib/types";

// A reusable library of discussion topics (name + description + an
// optional image and "Jump-Off Questions" - a few discussion-starters as
// free text) - distinct from the live weekly-topic publish/override flow
// (AdminWeeklyTopic.tsx, TopicBanner.tsx), which is about what's live
// *this* week. Anyone signed in can browse it (see api/src/http/
// handler.ts's GET /topic-catalog); only Admins can add to it (via
// NewTopicCatalogEntry.tsx).
export function AdminTopicCatalog() {
  const token = getIdToken();
  const admin = token ? isAdminClaim(decodeClaims(token)) : false;

  const [topics, setTopics] = useState<TopicCatalogEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.listTopicCatalog().then(setTopics).catch((err: unknown) => setError(String(err)));
  }, []);

  return (
    <div className="page">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <h2>Topic Catalog</h2>
        {admin && (
          <Link className="btn" to="/topic-catalog/new">
            + New Topic
          </Link>
        )}
      </div>
      <p style={{ color: "var(--muted)", fontSize: 13 }}>
        A shared library of discussion topics - pick from these (or add your own) when setting the
        weekly topic or a chapter override.
      </p>

      {error && <p className="error">{error}</p>}

      {!topics && <p>Loading&hellip;</p>}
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
                <div>
                  <strong>{t.name}</strong>
                  <div style={{ color: "var(--muted)", fontSize: 13 }}>{t.description}</div>
                </div>
              </div>
              {t.jumpOffQuestions && (
                <p style={{ fontSize: 13, whiteSpace: "pre-line", margin: 0 }}>{t.jumpOffQuestions}</p>
              )}
            </li>
          ))}
          {topics.length === 0 && <li>No topics in the catalog yet.</li>}
        </ul>
      )}
    </div>
  );
}
