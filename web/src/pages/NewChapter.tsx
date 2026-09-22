import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, uploadPhoto } from "../lib/api";
import { LANGUAGES, TIMEZONES } from "../lib/formOptions";

const emptyForm = {
  name: "",
  city: "",
  country: "",
  language: "en",
  timezone: "",
};

// Admin-only (see docs/SPEC.md's Roles & Permissions: "Admins: create and
// edit chapters"). The API itself also enforces this - see
// api/src/http/handler.ts's `requireAdmin` - this page just avoids showing
// a form a non-Admin can't submit.
export function NewChapter() {
  const [form, setForm] = useState(emptyForm);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [groupPhotoUrl, setGroupPhotoUrl] = useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingGroupPhoto, setUploadingGroupPhoto] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();

  function set<K extends keyof typeof emptyForm>(key: K, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
    setCoords(null); // city/country changed - the old coordinates no longer apply
  }

  async function handleLocate() {
    if (!form.city || !form.country) {
      setError("Enter a city and country first");
      return;
    }
    setLocating(true);
    setError(null);
    try {
      setCoords(await api.geocode(form.city, form.country));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not locate that city");
    } finally {
      setLocating(false);
    }
  }

  async function handleImageChange(
    e: React.ChangeEvent<HTMLInputElement>,
    setUploading: (v: boolean) => void,
    setUrl: (url: string) => void,
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const { uploadUrl, photoUrl } = await api.getNewChapterPhotoUploadUrl(file.type);
      await uploadPhoto(uploadUrl, file);
      setUrl(photoUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload image");
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!coords) {
      setError('Click "Locate" to find this group\'s coordinates first');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const chapter = await api.createChapter({
        name: form.name,
        city: form.city,
        country: form.country,
        language: form.language,
        timezone: form.timezone,
        logoUrl,
        groupPhotoUrl,
        lat: coords.lat,
        lng: coords.lng,
      });
      navigate(`/chapters/${chapter.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create group");
      setSubmitting(false);
    }
  }

  return (
    <div className="page">
      <h2>New Group</h2>
      <form onSubmit={handleSubmit} className="form-grid">
        <label>
          Name
          <input value={form.name} onChange={(e) => set("name", e.target.value)} required />
        </label>
        <label>
          City
          <input value={form.city} onChange={(e) => set("city", e.target.value)} required />
        </label>
        <label>
          Country
          <input value={form.country} onChange={(e) => set("country", e.target.value)} required />
        </label>
        <div>
          <button type="button" className="btn outline" onClick={handleLocate} disabled={locating}>
            {locating ? "Locating…" : "Locate"}
          </button>
          {coords && (
            <p style={{ fontSize: 13, color: "var(--muted)", margin: "6px 0 0" }}>
              Located: {coords.lat.toFixed(4)}, {coords.lng.toFixed(4)}
            </p>
          )}
        </div>
        <label>
          Language
          <select value={form.language} onChange={(e) => set("language", e.target.value)} required>
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Timezone
          <select value={form.timezone} onChange={(e) => set("timezone", e.target.value)} required>
            <option value="" disabled>
              — choose a timezone —
            </option>
            {TIMEZONES.map((tz) => (
              <option key={tz.value} value={tz.value}>
                {tz.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Logo (optional)
          <input
            type="file"
            accept="image/jpeg,image/png"
            onChange={(e) => handleImageChange(e, setUploadingLogo, setLogoUrl)}
            disabled={uploadingLogo}
          />
        </label>
        {uploadingLogo && <p className="hint">Uploading…</p>}
        {logoUrl && (
          <img src={logoUrl} alt="" style={{ maxWidth: 120, borderRadius: "var(--radius-sm)" }} />
        )}
        <label>
          Group photo (optional)
          <input
            type="file"
            accept="image/jpeg,image/png"
            onChange={(e) => handleImageChange(e, setUploadingGroupPhoto, setGroupPhotoUrl)}
            disabled={uploadingGroupPhoto}
          />
        </label>
        {uploadingGroupPhoto && <p className="hint">Uploading…</p>}
        {groupPhotoUrl && (
          <img
            src={groupPhotoUrl}
            alt=""
            style={{ maxWidth: 200, borderRadius: "var(--radius-sm)" }}
          />
        )}
        <button
          className="btn"
          type="submit"
          disabled={submitting || uploadingLogo || uploadingGroupPhoto}
        >
          {submitting ? "Creating…" : "Create Group"}
        </button>
      </form>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
