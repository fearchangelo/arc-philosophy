import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import type { ChapterSummary } from "../lib/types";

export function ChapterDirectory() {
  const [chapters, setChapters] = useState<ChapterSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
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
  }, []);

  return (
    <div className="page">
      <h2>Chapters</h2>
      {error && <p className="error">{error}</p>}
      {!chapters && !error && <p>Loading&hellip;</p>}
      {chapters && (
        <ul className="chapter-list">
          {chapters.map((chapter) => (
            <li key={chapter.id}>
              <Link to={`/chapters/${chapter.id}`}>
                {chapter.name} &mdash; {chapter.city}, {chapter.country}
              </Link>
              {chapter.distanceKm !== undefined && (
                <span className="distance">{Math.round(chapter.distanceKm)} km away</span>
              )}
            </li>
          ))}
          {chapters.length === 0 && <li>No chapters yet.</li>}
        </ul>
      )}
    </div>
  );
}
