import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { decodeClaims, getIdToken, isAdmin as isAdminClaim } from "../lib/auth";
import type { ChapterSummary } from "../lib/types";

const selectStyle = {
  padding: "11px 14px",
  border: "1px solid var(--line-strong)",
  borderRadius: "var(--radius-sm)",
  background: "var(--surface)",
};

function ChapterRow({ chapter, showDistance }: { chapter: ChapterSummary; showDistance: boolean }) {
  return (
    <li>
      <Link to={`/chapters/${chapter.id}`}>
        {chapter.name} &mdash; {chapter.city}, {chapter.country}
      </Link>
      <span className="distance">
        {showDistance && chapter.distanceKm !== undefined && `${Math.round(chapter.distanceKm)} km away · `}
        {chapter.memberCount ?? 0} member{chapter.memberCount === 1 ? "" : "s"}
      </span>
    </li>
  );
}

export function ChapterDirectory() {
  const token = getIdToken();
  const admin = token ? isAdminClaim(decodeClaims(token)) : false;

  const [chapters, setChapters] = useState<ChapterSummary[] | null>(null);
  const [leaderChapterIds, setLeaderChapterIds] = useState<Set<string> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nameFilter, setNameFilter] = useState("");
  const [countryFilter, setCountryFilter] = useState("");
  const [cityFilter, setCityFilter] = useState("");

  useEffect(() => {
    // Any signed-in user could lead one or more chapters (independent of
    // whether they're also an Admin) - this section is about that role,
    // not about the account tier.
    api
      .getMyLeaderships()
      .then((ids) => setLeaderChapterIds(new Set(ids)))
      .catch(() => setLeaderChapterIds(new Set()));
  }, []);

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

  const sorted = useMemo(() => {
    if (!chapters) return chapters;
    return admin
      ? [...chapters].sort((a, b) => a.country.localeCompare(b.country) || a.city.localeCompare(b.city))
      : chapters;
  }, [chapters, admin]);

  // Cascading: the city dropdown only ever offers cities within whichever
  // country is currently selected (or every city, if "All Countries").
  const countries = useMemo(
    () => [...new Set((chapters ?? []).map((c) => c.country))].sort(),
    [chapters],
  );
  const cities = useMemo(() => {
    const pool = countryFilter ? (chapters ?? []).filter((c) => c.country === countryFilter) : chapters ?? [];
    return [...new Set(pool.map((c) => c.city))].sort();
  }, [chapters, countryFilter]);

  function handleCountryChange(country: string) {
    setCountryFilter(country);
    setCityFilter(""); // the previously-selected city may not exist in the new country
  }

  const visible = useMemo(() => {
    if (!sorted) return sorted;
    if (!admin) return sorted;
    return sorted.filter((c) => {
      if (countryFilter && c.country !== countryFilter) return false;
      if (cityFilter && c.city !== cityFilter) return false;
      if (nameFilter.trim() && !c.name.toLowerCase().includes(nameFilter.trim().toLowerCase())) return false;
      return true;
    });
  }, [sorted, admin, countryFilter, cityFilter, nameFilter]);

  const leaderChapters = useMemo(() => {
    if (!sorted || !leaderChapterIds || leaderChapterIds.size === 0) return [];
    return sorted.filter((c) => leaderChapterIds.has(c.id));
  }, [sorted, leaderChapterIds]);

  return (
    <div className="page">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <h2>Chapters</h2>
        {admin && (
          <Link className="btn" to="/chapters/new">
            + New Chapter
          </Link>
        )}
      </div>

      {leaderChapters.length > 0 && (
        <>
          <h3>Your Chapters</h3>
          <ul className="chapter-list" data-testid="leader-chapters" style={{ marginBottom: 32 }}>
            {leaderChapters.map((chapter) => (
              <ChapterRow key={chapter.id} chapter={chapter} showDistance={!admin} />
            ))}
          </ul>
          <h3>All Chapters</h3>
        </>
      )}

      {admin && (
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 20 }}>
          <input
            placeholder="Filter by name"
            value={nameFilter}
            onChange={(e) => setNameFilter(e.target.value)}
            style={{ ...selectStyle, flex: "1 1 200px" }}
          />
          <select
            value={countryFilter}
            onChange={(e) => handleCountryChange(e.target.value)}
            style={{ ...selectStyle, flex: "1 1 160px" }}
          >
            <option value="">All Countries</option>
            {countries.map((country) => (
              <option key={country} value={country}>
                {country}
              </option>
            ))}
          </select>
          <select
            value={cityFilter}
            onChange={(e) => setCityFilter(e.target.value)}
            style={{ ...selectStyle, flex: "1 1 160px" }}
          >
            <option value="">All Cities</option>
            {cities.map((city) => (
              <option key={city} value={city}>
                {city}
              </option>
            ))}
          </select>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {!visible && !error && <p>Loading&hellip;</p>}
      {visible && (
        <ul className="chapter-list" data-testid="all-chapters">
          {visible.map((chapter) => (
            <ChapterRow key={chapter.id} chapter={chapter} showDistance={!admin} />
          ))}
          {visible.length === 0 && (
            <li>{admin && (nameFilter || countryFilter || cityFilter) ? "No chapters match." : "No chapters yet."}</li>
          )}
        </ul>
      )}
    </div>
  );
}
