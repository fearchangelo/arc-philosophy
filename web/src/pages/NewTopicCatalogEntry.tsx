import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, uploadPhoto } from "../lib/api";
import { t } from "../i18n";

// Admin-only (see NewChapter.tsx's comment) - the API itself also enforces
// this via requireAdmin, this page just avoids showing a form a non-Admin
// can't submit.
export function NewTopicCatalogEntry() {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [jumpOffQuestions, setJumpOffQuestions] = useState("");
  const [jumpOffQuestionsEs, setJumpOffQuestionsEs] = useState("");
  const [jumpOffQuestionsFr, setJumpOffQuestionsFr] = useState("");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();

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
      setError(err instanceof Error ? err.message : t("editGroup.couldNotUploadImage"));
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await api.createTopicCatalogEntry(
        name,
        description,
        imageUrl,
        jumpOffQuestions || null,
        jumpOffQuestionsEs || null,
        jumpOffQuestionsFr || null,
      );
      navigate("/topic-catalog");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("topicForm.couldNotSave"));
      setSubmitting(false);
    }
  }

  return (
    <div className="page">
      <h2>{t("topicForm.newTitle")}</h2>
      <p className="hint">{t("topicForm.newIntro")}</p>

      <form onSubmit={handleSubmit} className="form-grid">
        <label>
          {t("topicForm.name")}
          <input value={name} onChange={(e) => setName(e.target.value)} required />
        </label>
        <label>
          {t("topicForm.description")}
          <input value={description} onChange={(e) => setDescription(e.target.value)} required />
        </label>
        <label>
          {t("topicForm.jumpOffOptional")}
          <textarea
            value={jumpOffQuestions}
            onChange={(e) => setJumpOffQuestions(e.target.value)}
            placeholder={t("topicForm.jumpOffPlaceholder")}
            rows={4}
          />
        </label>
        <label>
          {t("topicForm.jumpOffEs")}
          <textarea
            value={jumpOffQuestionsEs}
            onChange={(e) => setJumpOffQuestionsEs(e.target.value)}
            placeholder={t("topicForm.translationPlaceholder")}
            rows={4}
          />
        </label>
        <label>
          {t("topicForm.jumpOffFr")}
          <textarea
            value={jumpOffQuestionsFr}
            onChange={(e) => setJumpOffQuestionsFr(e.target.value)}
            placeholder={t("topicForm.translationPlaceholder")}
            rows={4}
          />
        </label>
        <label>
          {t("topicForm.imageOptional")}
          <input
            type="file"
            accept="image/jpeg,image/png"
            onChange={handlePhotoChange}
            disabled={uploading}
          />
        </label>
        {imageUrl && (
          <img
            src={imageUrl}
            alt=""
            style={{ maxWidth: 200, borderRadius: "var(--radius-sm)", display: "block" }}
          />
        )}
        <button className="btn" type="submit" disabled={submitting || uploading}>
          {submitting ? t("common.saving") : t("topicForm.addToCatalog")}
        </button>
      </form>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
