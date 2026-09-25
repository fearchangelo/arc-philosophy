import { useState } from "react";
import { Link } from "react-router-dom";
import { api, uploadPhoto } from "../lib/api";
import { useTopicCatalog } from "../lib/useTopicCatalog";

// Admin-only (see NewChapter.tsx's comment). Publishing is an explicit
// action, not a Sunday cron (docs/PLAN.md's Stack section) - an Admin
// comes here and clicks publish when they're ready to. Effective through
// this ISO week's Sunday, then automatically stops applying on its own
// (topics/week.ts's isoWeekId keys the publish to the current week, and
// GET /chapters/{chapterId}/topic looks it up by *today's* week id, not
// whatever was last published) - no separate "expire" step needed here.
//
// One form, two ways to fill it: picking a catalog entry loads all of its
// fields (including its own image) so picking one and clicking Publish is
// enough on its own, but every field stays a plain editable input - typing
// over any of them (or never picking one at all) is the other path, not a
// separate mode.
export function AdminWeeklyTopic() {
  const catalog = useTopicCatalog();
  const [selectedSlug, setSelectedSlug] = useState("");
  const [text, setText] = useState("");
  const [description, setDescription] = useState("");
  const [jumpOffQuestions, setJumpOffQuestions] = useState("");
  const [photoUrl, setPhotoUrl] = useState<string | undefined>(undefined);
  const [uploading, setUploading] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function handlePickCatalogEntry(slug: string) {
    setSelectedSlug(slug);
    const entry = catalog.find((t) => t.slug === slug);
    if (!entry) return;
    setText(entry.name);
    setDescription(entry.description ?? "");
    setJumpOffQuestions(entry.jumpOffQuestions ?? "");
    setPhotoUrl(entry.imageUrl ?? undefined);
  }

  async function handlePhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const { uploadUrl, photoUrl: newUrl } = await api.getWeeklyTopicPhotoUploadUrl(file.type);
      await uploadPhoto(uploadUrl, file);
      setPhotoUrl(newUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload photo");
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!photoUrl) {
      setError("Upload an image first, or pick a catalog topic that already has one");
      return;
    }
    setSubmitting(true);
    setError(null);
    setStatus(null);
    try {
      await api.publishWeeklyTopic(photoUrl, text, description || null, jumpOffQuestions || null);
      setStatus("Published - posted to every group without its own override this week.");
      setSelectedSlug("");
      setText("");
      setDescription("");
      setJumpOffQuestions("");
      setPhotoUrl(undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not publish topic");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="page">
      <h2>Publish Weekly Topic</h2>
      <p className="hint">
        Posted to every group&rsquo;s chat, unless a Facilitator has already set their own override for
        this week (see docs/SPEC.md&rsquo;s Weekly Topic section).
      </p>
      <form onSubmit={handleSubmit} className="form-grid">
        <label>
          Pick from the topic catalog (optional)
          <select value={selectedSlug} onChange={(e) => handlePickCatalogEntry(e.target.value)}>
            <option value="">— choose an existing topic —</option>
            {catalog.map((t) => (
              <option key={t.slug} value={t.slug}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <p style={{ margin: "-8px 0 0" }}>
          <Link to="/topic-catalog" style={{ fontSize: 13 }}>
            Manage the topic catalog
          </Link>
        </p>
        <label>
          Topic title
          <input value={text} onChange={(e) => setText(e.target.value)} required />
        </label>
        <label>
          Description (optional)
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            style={{ resize: "vertical" }}
          />
        </label>
        <label>
          Jump-Off Questions (optional)
          <textarea
            value={jumpOffQuestions}
            onChange={(e) => setJumpOffQuestions(e.target.value)}
            rows={5}
            style={{ resize: "vertical" }}
          />
        </label>
        <label>
          Image
          <input
            type="file"
            accept="image/jpeg,image/png"
            onChange={handlePhotoChange}
            disabled={uploading}
          />
        </label>
        {photoUrl && <img src={photoUrl} alt="" style={{ maxWidth: 240 }} />}
        <button className="btn" type="submit" disabled={submitting || uploading}>
          {submitting ? "Publishing…" : "Publish"}
        </button>
      </form>
      {status && <p style={{ fontSize: 13 }}>{status}</p>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
