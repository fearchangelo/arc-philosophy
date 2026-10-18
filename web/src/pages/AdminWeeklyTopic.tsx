import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, uploadPhoto } from "../lib/api";
import { flagForCountryName } from "../lib/countryCodes";
import type { ChapterSummary } from "../lib/types";
import { useTopicCatalog } from "../lib/useTopicCatalog";
import { t } from "../i18n";

// Admin-only (see NewChapter.tsx's comment). Publishing is an explicit
// action, not a Sunday cron (docs/PLAN.md's Stack section) - an Admin
// comes here and clicks publish when they're ready to. Effective through
// the coming Saturday, then automatically stops applying on its own
// (topics/week.ts's topicWeekId keys the publish to the Sunday-Saturday
// week, and GET /chapters/{chapterId}/topic looks it up by *today's* id, not
// whatever was last published) - no separate "expire" step needed here.
//
// One form, two ways to fill it: picking a catalog entry loads all of its
// fields (including its own image) so picking one and clicking Publish is
// enough on its own, but every field stays a plain editable input - typing
// over any of them (or never picking one at all) is the other path, not a
// separate mode.
//
// "All groups" publishes the global topic; "Select groups" publishes to
// just the ticked groups as their own topic for the week, which wins over
// the global one - so two (or more) different topics can run the same week.
export function AdminWeeklyTopic() {
  const catalog = useTopicCatalog();
  const [selectedSlug, setSelectedSlug] = useState("");
  const [text, setText] = useState("");
  const [jumpOffQuestions, setJumpOffQuestions] = useState("");
  const [photoUrl, setPhotoUrl] = useState<string | undefined>(undefined);
  const [uploading, setUploading] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [target, setTarget] = useState<"all" | "selected">("all");
  const [groups, setGroups] = useState<ChapterSummary[]>([]);
  const [selectedGroups, setSelectedGroups] = useState<Set<string>>(new Set());

  useEffect(() => {
    api
      .listChapters()
      .then((all) =>
        setGroups(
          all.filter((c) => c.status === "active").sort((a, b) => a.name.localeCompare(b.name)),
        ),
      )
      .catch(() => setGroups([]));
  }, []);

  function toggleGroup(id: string) {
    setSelectedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handlePickCatalogEntry(slug: string) {
    setSelectedSlug(slug);
    const entry = catalog.find((e) => e.slug === slug);
    if (!entry) return;
    setText(entry.name);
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
    if (target === "selected" && selectedGroups.size === 0) {
      setError(t("weeklyTopic.needGroups"));
      return;
    }
    setSubmitting(true);
    setError(null);
    setStatus(null);
    try {
      if (target === "selected") {
        await api.publishWeeklyTopic(photoUrl, text, jumpOffQuestions || null, [...selectedGroups]);
        setStatus(t("weeklyTopic.publishedSelected", { count: String(selectedGroups.size) }));
        setSelectedGroups(new Set());
      } else {
        await api.publishWeeklyTopic(photoUrl, text, jumpOffQuestions || null);
        setStatus(t("weeklyTopic.published"));
      }
      setSelectedSlug("");
      setText("");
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
          <Link to="/topic-catalog" className="text-sm">
            {t("weeklyTopic.manageCatalog")}
          </Link>
        </p>
        <label>
          {t("weeklyTopic.topicTitle")}
          <input value={text} onChange={(e) => setText(e.target.value)} required />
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
        <fieldset style={{ border: "none", margin: 0, padding: 0 }}>
          <legend className="form-field" style={{ padding: 0, marginBottom: 8 }}>
            {t("weeklyTopic.appliesTo")}
          </legend>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <label className="choice-card">
              <input type="radio" checked={target === "all"} onChange={() => setTarget("all")} />
              <span>
                <strong>{t("weeklyTopic.allGroups")}</strong>
                <span>{t("weeklyTopic.allGroupsHint")}</span>
              </span>
            </label>
            <label className="choice-card">
              <input
                type="radio"
                checked={target === "selected"}
                onChange={() => setTarget("selected")}
              />
              <span>
                <strong>{t("weeklyTopic.selectGroups")}</strong>
                <span>{t("weeklyTopic.selectGroupsHint")}</span>
              </span>
            </label>
          </div>
        </fieldset>
        {target === "selected" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {groups.map((g) => (
              <label key={g.id} className="checkbox-label">
                <input
                  type="checkbox"
                  checked={selectedGroups.has(g.id)}
                  onChange={() => toggleGroup(g.id)}
                />
                {`${flagForCountryName(g.country)} ${g.name}`.trim()}
              </label>
            ))}
          </div>
        )}
        <button className="btn" type="submit" disabled={submitting || uploading}>
          {submitting ? t("weeklyTopic.publishing") : t("weeklyTopic.publish")}
        </button>
      </form>
      {status && <p className="text-sm">{status}</p>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
