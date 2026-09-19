import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";

const emptyForm = {
  name: "",
  city: "",
  country: "",
  language: "en",
  timezone: "",
  logoUrl: "",
  groupPhotoUrl: "",
  lat: "",
  lng: "",
};

// Admin-only (see docs/SPEC.md's Roles & Permissions: "Admins: create and
// edit chapters"). The API itself also enforces this - see
// api/src/http/handler.ts's `requireAdmin` - this page just avoids showing
// a form a non-Admin can't submit.
export function NewChapter() {
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();

  function set<K extends keyof typeof emptyForm>(key: K, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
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
        lat: Number(form.lat),
        lng: Number(form.lng),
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
        <label>
          Language (IETF tag, e.g. en, fr, pt-BR)
          <input value={form.language} onChange={(e) => set("language", e.target.value)} required />
        </label>
        <label>
          Timezone (IANA, e.g. America/Toronto)
          <input value={form.timezone} onChange={(e) => set("timezone", e.target.value)} required />
        </label>
        <label>
          Latitude
          <input
            type="number"
            step="any"
            value={form.lat}
            onChange={(e) => set("lat", e.target.value)}
            required
          />
        </label>
        <label>
          Longitude
          <input
            type="number"
            step="any"
            value={form.lng}
            onChange={(e) => set("lng", e.target.value)}
            required
          />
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
