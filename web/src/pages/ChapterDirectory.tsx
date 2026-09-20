import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { decodeClaims, getIdToken, isAdmin as isAdminClaim } from "../lib/auth";
import type { ChapterSummary } from "../lib/types";

export function ChapterDirectory() {
  const token = getIdToken();
  const admin = token ? isAdminClaim(decodeClaims(token)) : false;

  const [chapters, setChapters] = useState<ChapterSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    if (admin) {
      // Admins manage the whole network, not just their own neighborhood -
      // distance-from-me ordering (below) is a "which chapter should I
      // join" aid for Members, and reads as arbitrary/broken for someone
      // trying to find a specific chapter to administer. A plain,
      // filterable, alphabetical list is the normal pattern for that job.
      api
        .listChapters()
        .then(setChapters)
        .catch((err: unknown) => setError(String(err)));
      return;
    }
    // Nearest-chapter suggestion via browser geolocation, matched against
    // each chapter's city (see docs/SPEC.md's Chapters section). Falls
    // back to an alphabetical list if the browser denies/lacks geolocation
    // - it's a suggestion, not a requirement.
    navigator.geolocation?.getCurrentPosition(
      (pos) =>
        api
          .listChapters({ lat: pos.coords.latitude, lng: pos.coords.longitude })
          .then(setChapters)
          .catch((err: unknown) => setError(String(err))),
      () => api.listChapters().then(setChapters).catch((err: unknown) => setError(String(err))),
      { timeout: 5000 },
    );
  }, [admin]);

  const visible = useMemo(() => {
    if (!chapters) return chapters;
    const sorted = admin
      ? [...chapters].sort(
          (a, b) => a.country.localeCompare(b.country) || a.city.localeCompare(b.city),
        )
      : chapters;
    if (!admin || !filter.trim()) return sorted;
    const q = filter.trim().toLowerCase();
    return sorted.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q) ||
        c.country.toLowerCase().includes(q),
    );
  }, [chapters, admin, filter]);

  return (
    <div className="page">
      <h2>Chapters</h2>
      {admin && (
        <input
          placeholder="Filter by name, city, or country"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          style={{
            width: "100%",
            padding: "11px 14px",
            border: "1px solid var(--line-strong)",
            borderRadius: "var(--radius-sm)",
            background: "var(--surface)",
            marginBottom: 20,
          }}
        />
      )}
      {error && <p className="error">{error}</p>}
      {!visible && !error && <p>Loading&hellip;</p>}
      {visible && (
        <ul className="chapter-list">
          {visible.map((chapter) => (
            <li key={chapter.id}>
              <Link to={`/chapters/${chapter.id}`}>
                {chapter.name} &mdash; {chapter.city}, {chapter.country}
              </Link>
              {!admin && chapter.distanceKm !== undefined && (
                <span className="distance">{Math.round(chapter.distanceKm)} km away</span>
              )}
            </li>
          ))}
          {visible.length === 0 && <li>{admin && filter ? "No chapters match." : "No chapters yet."}</li>}
        </ul>
      )}
    </div>
  );
}
