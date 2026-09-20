import { useEffect, useState } from "react";
import { api, uploadPhoto } from "../lib/api";
import type { TopicCatalogEntry } from "../lib/types";

// A reusable library of discussion topics (name + description + an
// optional image and "Jump-Off Questions" - a few discussion-starters as
// free text) - distinct from the live weekly-topic publish/override flow
// (AdminWeeklyTopic.tsx, TopicBanner.tsx), which is about what's live
// *this* week. Anyone signed in can browse it (see api/src/http/
// handler.ts's GET /topic-catalog); only Admins can add to it.
export function AdminTopicCatalog() {
  const [topics, setTopics] = useState<TopicCatalogEntry[] | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [jumpOffQuestions, setJumpOffQuestions] = useState("");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function load() {
    api.listTopicCatalog().then(setTopics).catch((err: unknown) => setError(String(err)));
  }

  useEffect(load, []);

  async function handlePhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const { uploadUrl, photoUrl } = await api.getTopicCatalogPhotoUploadUrl(file.type);
      await uploadPhoto(uploadUrl, file);
      setImageUrl(photoUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload image");
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await api.createTopicCatalogEntry(name, description, imageUrl, jumpOffQuestions || null);
      setName("");
      setDescription("");
      setJumpOffQuestions("");
      setImageUrl(null);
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
        <label>
          Jump-Off Questions (optional)
          <textarea
            value={jumpOffQuestions}
            onChange={(e) => setJumpOffQuestions(e.target.value)}
            placeholder="A few questions to get the discussion going, one per line"
            rows={4}
            style={{
              padding: "11px 14px",
              border: "1px solid var(--line-strong)",
              borderRadius: "var(--radius-sm)",
              background: "var(--surface)",
              fontFamily: "inherit",
              fontSize: "inherit",
              fontWeight: 400,
              textTransform: "none",
              letterSpacing: "normal",
              resize: "vertical",
            }}
          />
        </label>
        <label>
          Image (optional)
          <input type="file" accept="image/jpeg,image/png" onChange={handlePhotoChange} disabled={uploading} />
        </label>
        {imageUrl && (
          <img
            src={imageUrl}
            alt=""
            style={{ maxWidth: 200, borderRadius: "var(--radius-sm)", display: "block" }}
          />
        )}
        <button className="btn" type="submit" disabled={submitting || uploading}>
          {submitting ? "Saving…" : "Add to catalog"}
        </button>
      </form>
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
