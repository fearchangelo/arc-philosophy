import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, uploadPhoto } from "../lib/api";
import { LANGUAGES, TIMEZONES } from "../lib/formOptions";
import { renderMarkdown } from "../lib/renderMarkdown";
import { useFeatureFlags } from "../lib/useFeatureFlags";
import type { Chapter } from "../lib/types";

// Admin-only (see NewChapter.tsx's comment - same reasoning applies here).
export function EditChapter() {
  const { chapterId } = useParams<{ chapterId: string }>();
  const navigate = useNavigate();
  const flags = useFeatureFlags();
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [locating, setLocating] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingGroupPhoto, setUploadingGroupPhoto] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!chapterId) return;
    api
      .getChapter(chapterId)
      .then(setChapter)
      .catch((err: unknown) => setError(String(err)));
  }, [chapterId]);

  function set<K extends keyof Chapter>(key: K, value: Chapter[K]) {
    setChapter((c) => (c ? { ...c, [key]: value } : c));
  }

  async function handleLocate() {
    if (!chapter) return;
    setLocating(true);
    setError(null);
    try {
      const coords = await api.geocode(chapter.city, chapter.country);
      set("lat", coords.lat);
      set("lng", coords.lng);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not locate that city");
    } finally {
      setLocating(false);
    }
  }

  async function handleImageChange(
    e: React.ChangeEvent<HTMLInputElement>,
    field: "logoUrl" | "groupPhotoUrl",
    setUploading: (v: boolean) => void,
  ) {
    const file = e.target.files?.[0];
    if (!file || !chapterId) return;
    setUploading(true);
    setError(null);
    try {
      const { uploadUrl, photoUrl } = await api.getChapterPhotoUploadUrl(chapterId, file.type);
      await uploadPhoto(uploadUrl, file);
      set(field, photoUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload image");
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!chapterId || !chapter) return;
    setSubmitting(true);
    setError(null);
    try {
      await Promise.all([
        api.updateChapter(chapterId, {
          name: chapter.name,
          city: chapter.city,
          country: chapter.country,
          language: chapter.language,
          timezone: chapter.timezone,
          logoUrl: chapter.logoUrl,
          groupPhotoUrl: chapter.groupPhotoUrl,
          lat: chapter.lat,
          lng: chapter.lng,
          defaultMeetingAddress: chapter.defaultMeetingAddress || null,
          meetingInstructions: chapter.meetingInstructions || null,
          description: chapter.description || null,
          stateProvince: chapter.stateProvince || null,
          donationUrl: chapter.donationUrl || null,
        }),
        // Its own endpoint, not part of ChapterEdits (see chapters/repo.ts) -
        // called alongside updateChapter here since this form edits both
        // together, but Admin-only for its own reason (a network-level
        // call, not a per-chapter one).
        api.setChapterStatus(chapterId, chapter.status),
      ]);
      navigate(`/chapters/${chapterId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update chapter");
      setSubmitting(false);
    }
  }

  if (!chapter) {
    return (
      <div className="page">
        {error ? <p className="error">{error}</p> : <p className="loading">Loading&hellip;</p>}
      </div>
    );
  }

  return (
    <div className="page">
      <h2>Edit {chapter.name}</h2>
      <form onSubmit={handleSubmit} className="form-grid">
        <label>
          Name
          <input value={chapter.name} onChange={(e) => set("name", e.target.value)} required />
        </label>
        <label>
          City
          <input value={chapter.city} onChange={(e) => set("city", e.target.value)} required />
        </label>
        <label>
          State/Province (optional)
          <input
            value={chapter.stateProvince ?? ""}
            onChange={(e) => set("stateProvince", e.target.value || null)}
          />
        </label>
        <label>
          Country
          <input
            value={chapter.country}
            onChange={(e) => set("country", e.target.value)}
            required
          />
        </label>
        <label>
          Status
          <select
            value={chapter.status}
            onChange={(e) => set("status", e.target.value as Chapter["status"])}
          >
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </label>
        <label>
          Language
          <select
            value={chapter.language}
            onChange={(e) => set("language", e.target.value)}
            required
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Timezone
          <select
            value={chapter.timezone}
            onChange={(e) => set("timezone", e.target.value)}
            required
          >
            {TIMEZONES.map((tz) => (
              <option key={tz.value} value={tz.value}>
                {tz.label}
              </option>
            ))}
          </select>
        </label>
        <div>
          <p style={{ fontSize: 13, color: "var(--muted)", margin: "0 0 6px" }}>
            Location: {chapter.lat.toFixed(4)}, {chapter.lng.toFixed(4)}
          </p>
          <button type="button" className="btn outline" onClick={handleLocate} disabled={locating}>
            {locating ? "Locating…" : "Re-locate from City/Country"}
          </button>
        </div>
        <label>
          Description (optional, Markdown supported)
          <textarea
            value={chapter.description ?? ""}
            onChange={(e) => set("description", e.target.value || null)}
            placeholder="What this chapter is about, shown to prospective members before they join"
            rows={5}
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
        {chapter.description && (
          <div>
            <p className="hint" style={{ margin: "-8px 0 6px" }}>
              Preview
            </p>
            <div
              className="chapter-description"
              style={{ margin: 0, maxWidth: "none" }}
              dangerouslySetInnerHTML={{ __html: renderMarkdown(chapter.description) }}
            />
          </div>
        )}
        <label>
          Default Meeting Address (optional)
          <input
            value={chapter.defaultMeetingAddress ?? ""}
            onChange={(e) => set("defaultMeetingAddress", e.target.value || null)}
            placeholder="123 Main St, Springfield"
          />
        </label>
        {chapter.defaultMeetingAddress && (
          <p style={{ fontSize: 13, margin: "-8px 0 0" }}>
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(chapter.defaultMeetingAddress)}`}
              target="_blank"
              rel="noreferrer"
            >
              View on Google Maps
            </a>
          </p>
        )}
        <label>
          Instructions (optional)
          <textarea
            value={chapter.meetingInstructions ?? ""}
            onChange={(e) => set("meetingInstructions", e.target.value || null)}
            placeholder="e.g. Ring unit 4B, enter through the back door"
            rows={3}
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
        {flags.donations && (
          <label>
            Zeffy Donation URL (optional)
            <input
              value={chapter.donationUrl ?? ""}
              onChange={(e) => set("donationUrl", e.target.value || null)}
              placeholder="https://www.zeffy.com/en-US/donation-form/..."
            />
          </label>
        )}
        <label>
          Logo
          <input
            type="file"
            accept="image/jpeg,image/png"
            onChange={(e) => handleImageChange(e, "logoUrl", setUploadingLogo)}
            disabled={uploadingLogo}
          />
        </label>
        {uploadingLogo && <p className="hint">Uploading…</p>}
        {chapter.logoUrl && (
          <img
            src={chapter.logoUrl}
            alt=""
            style={{ maxWidth: 120, borderRadius: "var(--radius-sm)" }}
          />
        )}
        <label>
          Group photo
          <input
            type="file"
            accept="image/jpeg,image/png"
            onChange={(e) => handleImageChange(e, "groupPhotoUrl", setUploadingGroupPhoto)}
            disabled={uploadingGroupPhoto}
          />
        </label>
        {uploadingGroupPhoto && <p className="hint">Uploading…</p>}
        {chapter.groupPhotoUrl && (
          <img
            src={chapter.groupPhotoUrl}
            alt=""
            style={{ maxWidth: 200, borderRadius: "var(--radius-sm)" }}
          />
        )}
        <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
          <button
            className="btn"
            type="submit"
            disabled={submitting || uploadingLogo || uploadingGroupPhoto}
          >
            {submitting ? "Saving…" : "Save Changes"}
          </button>
          <button
            type="button"
            className="link-btn"
            onClick={() => navigate(`/chapters/${chapterId}`)}
          >
            Cancel
          </button>
        </div>
      </form>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
