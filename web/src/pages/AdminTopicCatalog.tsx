import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { TopicCatalogEntry } from "../lib/types";

// A reusable library of discussion topics (name + description) - distinct
// from the live weekly-topic publish/override flow (AdminWeeklyTopic.tsx,
// TopicBanner.tsx), which is about what's live *this* week. Anyone signed
// in can browse it (see api/src/http/handler.ts's GET /topic-catalog);
// only Admins can add to it.
export function AdminTopicCatalog() {
  const [topics, setTopics] = useState<TopicCatalogEntry[] | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function load() {
    api.listTopicCatalog().then(setTopics).catch((err: unknown) => setError(String(err)));
  }

  useEffect(load, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await api.createTopicCatalogEntry(name, description);
      setName("");
      setDescription("");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save topic");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="page">
      <h2>Topic Catalog</h2>
      <p style={{ color: "var(--muted)", fontSize: 13 }}>
        A shared library of discussion topics - pick from these (or add your own) when setting the
        weekly topic or a chapter override.
      </p>

      <form onSubmit={handleSubmit} className="form-grid" style={{ marginBottom: 32 }}>
        <label>
          Topic name
          <input value={name} onChange={(e) => setName(e.target.value)} required />
        </label>
        <label>
          Description
          <input value={description} onChange={(e) => setDescription(e.target.value)} required />
        </label>
        <button className="btn" type="submit" disabled={submitting}>
          {submitting ? "Saving…" : "Add to catalog"}
        </button>
      </form>
      {error && <p className="error">{error}</p>}

      {!topics && <p>Loading&hellip;</p>}
      {topics && (
        <ul className="chapter-list">
          {topics.map((t) => (
            <li key={t.slug} style={{ flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
              <strong>{t.name}</strong>
              <span style={{ color: "var(--muted)", fontSize: 13 }}>{t.description}</span>
            </li>
          ))}
          {topics.length === 0 && <li>No topics in the catalog yet.</li>}
        </ul>
      )}
    </div>
  );
}
