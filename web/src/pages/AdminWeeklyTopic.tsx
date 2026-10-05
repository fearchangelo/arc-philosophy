import { useState } from "react";
import { Link } from "react-router-dom";
import { api, uploadPhoto } from "../lib/api";
import { useTopicCatalog } from "../lib/useTopicCatalog";
import { t } from "../i18n";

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
    const entry = catalog.find((e) => e.slug === slug);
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
      setError(err instanceof Error ? err.message : t("common.couldNotUploadPhoto"));
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!photoUrl) {
      setError(t("weeklyTopic.needImage"));
      return;
    }
    setSubmitting(true);
    setError(null);
    setStatus(null);
    try {
      await api.publishWeeklyTopic(photoUrl, text, description || null, jumpOffQuestions || null);
      setStatus(t("weeklyTopic.published"));
      setSelectedSlug("");
      setText("");
      setDescription("");
      setJumpOffQuestions("");
      setPhotoUrl(undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("weeklyTopic.couldNotPublish"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="page">
      <h2>{t("weeklyTopic.title")}</h2>
      <p className="hint">{t("weeklyTopic.intro")}</p>
      <form onSubmit={handleSubmit} className="form-grid">
        <label>
          {t("weeklyTopic.pickFromCatalog")}
          <select value={selectedSlug} onChange={(e) => handlePickCatalogEntry(e.target.value)}>
            <option value="">{t("topic.chooseExisting")}</option>
            {catalog.map((entry) => (
              <option key={entry.slug} value={entry.slug}>
                {entry.name}
              </option>
            ))}
          </select>
        </label>
        <p style={{ margin: "-8px 0 0" }}>
          <Link to="/topic-catalog" style={{ fontSize: 13 }}>
            {t("weeklyTopic.manageCatalog")}
          </Link>
        </p>
        <label>
          {t("weeklyTopic.topicTitle")}
          <input value={text} onChange={(e) => setText(e.target.value)} required />
        </label>
        <label>
          {t("topicForm.descriptionOptional")}
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            style={{ resize: "vertical" }}
          />
        </label>
        <label>
          {t("topicForm.jumpOffOptional")}
          <textarea
            value={jumpOffQuestions}
            onChange={(e) => setJumpOffQuestions(e.target.value)}
            rows={5}
            style={{ resize: "vertical" }}
          />
        </label>
        <label>
          {t("topicForm.image")}
          <input
            type="file"
            accept="image/jpeg,image/png"
            onChange={handlePhotoChange}
            disabled={uploading}
          />
        </label>
        {photoUrl && <img src={photoUrl} alt="" style={{ maxWidth: 240 }} />}
        <button className="btn" type="submit" disabled={submitting || uploading}>
          {submitting ? t("weeklyTopic.publishing") : t("weeklyTopic.publish")}
        </button>
      </form>
      {status && <p style={{ fontSize: 13 }}>{status}</p>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
