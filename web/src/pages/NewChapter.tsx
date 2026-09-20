import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { LANGUAGES, TIMEZONES } from "../lib/formOptions";

const emptyForm = {
  name: "",
  city: "",
  country: "",
  language: "en",
  timezone: "",
  logoUrl: "",
  groupPhotoUrl: "",
};

// Admin-only (see docs/SPEC.md's Roles & Permissions: "Admins: create and
// edit chapters"). The API itself also enforces this - see
// api/src/http/handler.ts's `requireAdmin` - this page just avoids showing
// a form a non-Admin can't submit.
export function NewChapter() {
  const [form, setForm] = useState(emptyForm);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!coords) {
      setError('Click "Locate" to find this chapter\'s coordinates first');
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
        logoUrl: form.logoUrl || null,
        groupPhotoUrl: form.groupPhotoUrl || null,
        lat: coords.lat,
        lng: coords.lng,
      });
      navigate(`/chapters/${chapter.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create chapter");
      setSubmitting(false);
    }
  }

  return (
    <div className="page">
      <h2>New Chapter</h2>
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
          Logo URL (optional)
          <input value={form.logoUrl} onChange={(e) => set("logoUrl", e.target.value)} />
        </label>
        <label>
          Group photo URL (optional)
          <input value={form.groupPhotoUrl} onChange={(e) => set("groupPhotoUrl", e.target.value)} />
        </label>
        <button className="btn" type="submit" disabled={submitting}>
          {submitting ? "Creating…" : "Create Chapter"}
        </button>
      </form>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
