import { useEffect, useState } from "react";
import { api, uploadPhoto } from "../lib/api";
import { useTopicCatalog } from "../lib/useTopicCatalog";
import { TopicDetailModal } from "./TopicDetailModal";
import type { EffectiveTopic } from "../lib/types";
import { t } from "../i18n";

// SPEC.md's Weekly Topic: shows the global directive, or a chapter's own
// override if a Leader has set one for this week. The override form here
// is scoped to this chapter only - publishing the global topic is a
// separate Admin-only page (see AdminWeeklyTopic.tsx).
export function TopicBanner({
  chapterId,
  canModerate,
}: {
  chapterId: string;
  canModerate: boolean;
}) {
  const catalog = useTopicCatalog(canModerate);
  const [selectedSlug, setSelectedSlug] = useState("");
  const [topic, setTopic] = useState<EffectiveTopic | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [photoUrl, setPhotoUrl] = useState<string | undefined>(undefined);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showDetail, setShowDetail] = useState(false);

  useEffect(() => {
    api
      .getChapterTopic(chapterId)
      .then(setTopic)
      .catch(() => setTopic(null))
      .finally(() => setLoaded(true));
  }, [chapterId]);

  async function handlePhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const { uploadUrl, photoUrl: newUrl } = await api.getChapterTopicPhotoUploadUrl(
        chapterId,
        file.type,
      );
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
    try {
      const selectedEntry = catalog.find((entry) => entry.slug === selectedSlug);
      await api.setChapterTopic(
        chapterId,
        photoUrl ?? topic?.imageUrl ?? "",
        text,
        selectedEntry?.description ?? null,
        selectedEntry?.jumpOffQuestions ?? null,
      );
      setEditing(false);
      setSelectedSlug("");
      setTopic(await api.getChapterTopic(chapterId));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("topic.couldNotSet"));
    }
  }

  if (!loaded) return null;

  return (
    <div className="admin-panel">
      {topic ? (
        <div className="topic-banner-layout">
          <div className="topic-banner-main">
            <h3>This Week&rsquo;s Topic {topic.source === "override" && "(group override)"}</h3>
            {topic.imageUrl && (
              <img
                src={topic.imageUrl}
                alt=""
                style={{ maxWidth: 240, display: "block", margin: "0 auto 8px" }}
              />
            )}
            <button className="topic-title-btn" onClick={() => setShowDetail(true)}>
              {topic.text}
            </button>
          </div>
          {topic.jumpOffQuestions && (
            <div className="topic-banner-questions">
              <h4 style={{ marginTop: 0, textAlign: "center" }}>{t("topic.jumpOffQuestions")}</h4>
              <p style={{ whiteSpace: "pre-line", margin: 0 }}>{topic.jumpOffQuestions}</p>
            </div>
          )}
        </div>
      ) : (
        <p className="muted">{t("topic.noneThisWeek")}</p>
      )}

      {topic && showDetail && (
        <TopicDetailModal topic={topic} onClose={() => setShowDetail(false)} />
      )}

      {canModerate && !editing && (
        <button className="mute-btn" onClick={() => setEditing(true)}>
          {t("topic.override")}
        </button>
      )}
      {canModerate && editing && (
        <form onSubmit={handleSubmit}>
          <select
            value={selectedSlug}
            onChange={(e) => {
              const slug = e.target.value;
              setSelectedSlug(slug);
              const entry = catalog.find((e) => e.slug === slug);
              if (entry) setText(entry.name);
            }}
            style={{ marginBottom: 8, display: "block" }}
          >
            <option value="">{t("topic.chooseExisting")}</option>
            {catalog.map((entry) => (
              <option key={entry.slug} value={entry.slug}>
                {entry.name}
              </option>
            ))}
          </select>
          <div className="inline-form">
            <input
              placeholder={t("topic.thisWeeksTopic")}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setSelectedSlug("");
              }}
              required
            />
            <input
              type="file"
              accept="image/jpeg,image/png"
              onChange={handlePhotoChange}
              disabled={uploading}
            />
            <button className="btn" type="submit" disabled={uploading}>
              {t("common.save")}
            </button>
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                setEditing(false);
                setSelectedSlug("");
                setText("");
                setPhotoUrl(undefined);
                setError(null);
              }}
            >
              {t("common.cancel")}
            </button>
          </div>
        </form>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
