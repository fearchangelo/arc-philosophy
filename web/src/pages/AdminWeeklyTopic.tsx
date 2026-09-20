import { useState } from "react";
import { Link } from "react-router-dom";
import { api, uploadPhoto } from "../lib/api";
import { useTopicCatalog } from "../lib/useTopicCatalog";

// Admin-only (see NewChapter.tsx's comment). Publishing is an explicit
// action, not a Sunday cron (docs/PLAN.md's Stack section) - an Admin
// comes here and clicks publish when they're ready to.
export function AdminWeeklyTopic() {
  const catalog = useTopicCatalog();
  const [selectedSlug, setSelectedSlug] = useState("");
  const [text, setText] = useState("");
  const [photoUrl, setPhotoUrl] = useState<string | undefined>(undefined);
  const [uploading, setUploading] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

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
      setError("Upload an image first");
      return;
    }
    setSubmitting(true);
    setError(null);
    setStatus(null);
    try {
      const selectedEntry = catalog.find((t) => t.slug === selectedSlug);
      await api.publishWeeklyTopic(
        photoUrl,
        text,
        selectedEntry?.description ?? null,
        selectedEntry?.jumpOffQuestions ?? null,
      );
      setStatus("Published - posted to every chapter without its own override this week.");
      setText("");
      setSelectedSlug("");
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
        Posted to every chapter&rsquo;s chat, unless a Leader has already set their own
        override for this week (see docs/SPEC.md&rsquo;s Weekly Topic section).
      </p>
      <form onSubmit={handleSubmit} className="form-grid">
        <label>
          Pick from the topic catalog (optional)
          <select
            value={selectedSlug}
            onChange={(e) => {
              const slug = e.target.value;
              setSelectedSlug(slug);
              const entry = catalog.find((t) => t.slug === slug);
              if (entry) setText(entry.name);
            }}
          >
            <option value="">— choose an existing topic —</option>
            {catalog.map((t) => (
              <option key={t.slug} value={t.slug}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        {selectedSlug && (
          <p style={{ color: "var(--muted)", fontSize: 13, margin: "-8px 0 0" }}>
            {catalog.find((t) => t.slug === selectedSlug)?.description}
          </p>
        )}
        <label>
          Topic
          <input
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setSelectedSlug("");
            }}
            required
          />
        </label>
        <p style={{ margin: "-8px 0 0" }}>
          <Link to="/topic-catalog" style={{ fontSize: 13 }}>
            Manage the topic catalog
          </Link>
        </p>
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
