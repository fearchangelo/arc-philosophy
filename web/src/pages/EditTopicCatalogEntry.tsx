import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, uploadPhoto } from "../lib/api";
import type { TopicCatalogEntry } from "../lib/types";

// Admin-only (see NewChapter.tsx's comment) - mirrors NewTopicCatalogEntry.tsx's
// form. No GET /topic-catalog/{slug} endpoint exists, so this loads the
// entry out of the same list the catalog page already fetches.
export function EditTopicCatalogEntry() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const [topic, setTopic] = useState<TopicCatalogEntry | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!slug) return;
    api
      .listTopicCatalog()
      .then((topics) => {
        const found = topics.find((t) => t.slug === slug);
        if (!found) throw new Error("Topic not found");
        setTopic(found);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [slug]);

  function set<K extends keyof TopicCatalogEntry>(key: K, value: TopicCatalogEntry[K]) {
    setTopic((t) => (t ? { ...t, [key]: value } : t));
  }

  async function handlePhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const { uploadUrl, photoUrl } = await api.getTopicCatalogPhotoUploadUrl(file.type);
      await uploadPhoto(uploadUrl, file);
      set("imageUrl", photoUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload image");
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!slug || !topic) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.updateTopicCatalogEntry(slug, {
        name: topic.name,
        description: topic.description,
        imageUrl: topic.imageUrl,
        jumpOffQuestions: topic.jumpOffQuestions,
        jumpOffQuestionsEs: topic.jumpOffQuestionsEs,
        jumpOffQuestionsFr: topic.jumpOffQuestionsFr,
      });
      navigate("/topic-catalog");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save topic");
      setSubmitting(false);
    }
  }

  if (!topic) {
    return (
      <div className="page">
        {error ? <p className="error">{error}</p> : <p className="loading">Loading&hellip;</p>}
      </div>
    );
  }

  return (
    <div className="page">
      <h2>Edit Topic</h2>

      <form onSubmit={handleSubmit} className="form-grid">
        <label>
          Topic name
          <input value={topic.name} onChange={(e) => set("name", e.target.value)} required />
        </label>
        <label>
          Description
          <input
            value={topic.description}
            onChange={(e) => set("description", e.target.value)}
            required
          />
        </label>
        <label>
          Jump-Off Questions (optional)
          <textarea
            value={topic.jumpOffQuestions ?? ""}
            onChange={(e) => set("jumpOffQuestions", e.target.value || null)}
            placeholder="A few questions to get the discussion going, one per line"
            rows={4}
          />
        </label>
        <label>
          Jump-Off Questions in Spanish (optional)
          <textarea
            value={topic.jumpOffQuestionsEs ?? ""}
            onChange={(e) => set("jumpOffQuestionsEs", e.target.value || null)}
            placeholder="Translation of the questions above, if you have one"
            rows={4}
          />
        </label>
        <label>
          Jump-Off Questions in French (optional)
          <textarea
            value={topic.jumpOffQuestionsFr ?? ""}
            onChange={(e) => set("jumpOffQuestionsFr", e.target.value || null)}
            placeholder="Translation of the questions above, if you have one"
            rows={4}
          />
        </label>
        <label>
          Image (optional)
          <input
            type="file"
            accept="image/jpeg,image/png"
            onChange={handlePhotoChange}
            disabled={uploading}
          />
        </label>
        {topic.imageUrl && (
          <img
            src={topic.imageUrl}
            alt=""
            style={{ maxWidth: 200, borderRadius: "var(--radius-sm)", display: "block" }}
          />
        )}
        <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
          <button className="btn" type="submit" disabled={submitting || uploading}>
            {submitting ? "Saving…" : "Save Changes"}
          </button>
          <button type="button" className="link-btn" onClick={() => navigate("/topic-catalog")}>
            Cancel
          </button>
        </div>
      </form>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
