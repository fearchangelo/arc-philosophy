import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../lib/api";
import type { Chapter } from "../lib/types";

// Admin-only (see NewChapter.tsx's comment - same reasoning applies here).
export function EditChapter() {
  const { chapterId } = useParams<{ chapterId: string }>();
  const navigate = useNavigate();
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!chapterId) return;
    api.getChapter(chapterId).then(setChapter).catch((err: unknown) => setError(String(err)));
  }, [chapterId]);

  function set<K extends keyof Chapter>(key: K, value: Chapter[K]) {
    setChapter((c) => (c ? { ...c, [key]: value } : c));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!chapterId || !chapter) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.updateChapter(chapterId, {
        name: chapter.name,
        city: chapter.city,
        country: chapter.country,
        language: chapter.language,
        timezone: chapter.timezone,
        logoUrl: chapter.logoUrl,
        groupPhotoUrl: chapter.groupPhotoUrl,
        lat: chapter.lat,
        lng: chapter.lng,
      });
      navigate(`/chapters/${chapterId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update chapter");
      setSubmitting(false);
    }
  }

  if (!chapter) {
    return (
      <div className="page">
        {error ? <p className="error">{error}</p> : <p>Loading&hellip;</p>}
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
          Country
          <input value={chapter.country} onChange={(e) => set("country", e.target.value)} required />
        </label>
        <label>
          Language (IETF tag)
          <input
            value={chapter.language}
            onChange={(e) => set("language", e.target.value)}
            required
          />
        </label>
        <label>
          Timezone (IANA)
          <input
            value={chapter.timezone}
            onChange={(e) => set("timezone", e.target.value)}
            required
          />
        </label>
        <label>
          Latitude
          <input
            type="number"
            step="any"
            value={chapter.lat}
            onChange={(e) => set("lat", Number(e.target.value))}
            required
          />
        </label>
        <label>
          Longitude
          <input
            type="number"
            step="any"
            value={chapter.lng}
            onChange={(e) => set("lng", Number(e.target.value))}
            required
          />
        </label>
        <label>
          Logo URL
          <input value={chapter.logoUrl ?? ""} onChange={(e) => set("logoUrl", e.target.value)} />
        </label>
        <label>
          Group photo URL
          <input
            value={chapter.groupPhotoUrl ?? ""}
            onChange={(e) => set("groupPhotoUrl", e.target.value)}
          />
        </label>
        <button className="btn" type="submit" disabled={submitting}>
          {submitting ? "Saving…" : "Save Changes"}
        </button>
      </form>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
