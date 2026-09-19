import { useState } from "react";
import { api, uploadPhoto } from "../lib/api";
import { useTopicCatalogNames } from "../lib/useTopicCatalog";

// Admin-only (see NewChapter.tsx's comment). Publishing is an explicit
// action, not a Sunday cron (docs/PLAN.md's Stack section) - an Admin
// comes here and clicks publish when they're ready to.
export function AdminWeeklyTopic() {
  const catalogNames = useTopicCatalogNames();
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
      await api.publishWeeklyTopic(photoUrl, text);
      setStatus("Published - posted to every chapter without its own override this week.");
      setText("");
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
      <p style={{ color: "var(--muted)", fontSize: 13 }}>
        Posted to every chapter&rsquo;s chat, unless a Leader has already set their own
        override for this week (see docs/SPEC.md&rsquo;s Weekly Topic section).
      </p>
      <form onSubmit={handleSubmit} className="form-grid">
        <label>
          Topic
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            list="topic-catalog-names"
            required
          />
        </label>
        <datalist id="topic-catalog-names">
          {catalogNames.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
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
