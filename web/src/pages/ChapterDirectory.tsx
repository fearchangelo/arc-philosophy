import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { decodeClaims, getIdToken, isAdmin as isAdminClaim } from "../lib/auth";
import { flagForCountryName } from "../lib/countryCodes";
import { FilterSummary } from "../components/FilterSummary";
import type { ChapterSummary } from "../lib/types";
import { t, tn } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

function ChapterRow({
  chapter,
  showDistance,
  isMember,
  isFacilitator = false,
}: {
  chapter: ChapterSummary;
  showDistance: boolean;
  isMember: boolean;
  isFacilitator?: boolean;
}) {
  const flag = flagForCountryName(chapter.country);
  return (
    <li className="link-row">
      <Link to={`/chapters/${chapter.id}`}>
        {flag ? `${flag} ` : ""}
        {chapter.name}
        {isMember && <span className="member-badge">{t("roles.member")}</span>}
        {isFacilitator && <span className="member-badge">{t("roles.facilitator")}</span>}
      </Link>
      <span className="distance">
        {chapter.status === "inactive" && `${t("groups.inactive")} · `}
        {showDistance &&
          chapter.distanceKm !== undefined &&
          `${t("groups.kmAway", { km: Math.round(chapter.distanceKm) })} · `}
        {tn("groups.members", chapter.memberCount ?? 0)}
      </span>
    </li>
  );
}

export function ChapterDirectory() {
  const token = getIdToken();
  const admin = token ? isAdminClaim(decodeClaims(token)) : false;

  const [chapters, setChapters] = useState<ChapterSummary[] | null>(null);
  const [leaderChapterIds, setLeaderChapterIds] = useState<Set<string> | null>(null);
  const [memberChapterIds, setMemberChapterIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [nameFilter, setNameFilter] = useState("");
  const [countryFilter, setCountryFilter] = useState("");
  const [cityFilter, setCityFilter] = useState("");
  const [sortBy, setSortBy] = useState<"name" | "members" | "created" | "status">("name");

  usePageLoading(!chapters && !error);
  useEffect(() => {
    // A signed-out visitor (public browsing) has neither - skip the calls
    // entirely rather than let them 401 for no reason. leaderChapterIds
    // stays null and memberChapterIds stays its initial empty Set, which
    // already render as "no leadership/membership", so nothing downstream
    // needs its own anonymous-specific branch.
    if (!token) return;
    // Any signed-in user could lead one or more chapters (independent of
    // whether they're also an Admin) - this section is about that role,
    // not about the account tier.
    api
      .getMyLeaderships()
      .then((ids) => setLeaderChapterIds(new Set(ids)))
      .catch(() => setLeaderChapterIds(new Set()));
    api
      .getMyMemberships()
      .then((ids) => setMemberChapterIds(new Set(ids)))
      .catch(() => setMemberChapterIds(new Set()));
  }, [token]);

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
      () =>
        api
          .listChapters()
          .then(setChapters)
          .catch((err: unknown) => setError(String(err))),
      { timeout: 5000 },
    );
  }, [admin]);

  const sorted = useMemo(() => {
    if (!chapters) return chapters;
    if (!admin) return chapters; // distance-from-me order, set above - not user-selectable
    const list = [...chapters];
    switch (sortBy) {
      case "members":
        return list.sort((a, b) => (b.memberCount ?? 0) - (a.memberCount ?? 0));
      case "created":
        // ?? "" guards a chapter whose directory copy predates createdAt
        // being added to it (see scripts/seed/backfill-chapter-created-at.ts) -
        // without it, one stray undefined crashes the whole page.
        return list.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "")); // newest first
      case "status":
        return list.sort(
          (a, b) => (a.status ?? "").localeCompare(b.status ?? "") || a.name.localeCompare(b.name),
        );
      case "name":
      default:
        return list.sort((a, b) => a.name.localeCompare(b.name));
    }
  }, [chapters, admin, sortBy]);

  // Cascading: the city dropdown only ever offers cities within whichever
  // country is currently selected (or every city, if "All Countries").
  const countries = useMemo(
    () => [...new Set((chapters ?? []).map((c) => c.country))].sort(),
    [chapters],
  );
  const cities = useMemo(() => {
    const pool = countryFilter
      ? (chapters ?? []).filter((c) => c.country === countryFilter)
      : (chapters ?? []);
    return [...new Set(pool.map((c) => c.city))].sort();
  }, [chapters, countryFilter]);

  function handleCountryChange(country: string) {
    setCountryFilter(country);
    setCityFilter(""); // the previously-selected city may not exist in the new country
  }

  // A Member's own groups get their own section at the top (moved here
  // from Profile.tsx) and drop out of "Find a group near you" - that list
  // is for finding a group to join. Admins keep one full list.
  const myChapters = useMemo(
    () => (admin || !sorted ? [] : sorted.filter((c) => memberChapterIds.has(c.id))),
    [admin, sorted, memberChapterIds],
  );

  const visible = useMemo(() => {
    if (!sorted) return sorted;
    if (!admin)
      return sorted.filter(
        (c) => !memberChapterIds.has(c.id) && (!countryFilter || c.country === countryFilter),
      );
    return sorted.filter((c) => {
      if (countryFilter && c.country !== countryFilter) return false;
      if (cityFilter && c.city !== cityFilter) return false;
      if (nameFilter.trim() && !c.name.toLowerCase().includes(nameFilter.trim().toLowerCase()))
        return false;
      return true;
    });
  }, [sorted, admin, memberChapterIds, countryFilter, cityFilter, nameFilter]);

  // A Member's country dropdown under "Find a group near you" - only the
  // countries that list actually has a group in (their own groups are
  // already on top), so no choice ever comes up empty.
  const findCountries = useMemo(
    () =>
      admin || !sorted
        ? []
        : [
            ...new Set(sorted.filter((c) => !memberChapterIds.has(c.id)).map((c) => c.country)),
          ].sort(),
    [admin, sorted, memberChapterIds],
  );

  // Admins only - a non-Admin Facilitator's groups are tagged in "Groups
  // I'm a member of" instead.
  const leaderChapters = useMemo(() => {
    if (!admin || !sorted || !leaderChapterIds || leaderChapterIds.size === 0) return [];
    return sorted.filter((c) => leaderChapterIds.has(c.id));
  }, [admin, sorted, leaderChapterIds]);

  const filtersActive = Boolean(nameFilter.trim() || countryFilter || cityFilter);

  function clearFilters() {
    setNameFilter("");
    handleCountryChange("");
  }

  return (
    <div className="page">
      {myChapters.length > 0 && (
        <>
          <h2>{t("groups.mine")}</h2>
          <ul className="chapter-list" data-testid="my-chapters" style={{ marginBottom: 32 }}>
            {myChapters.map((chapter) => (
              <ChapterRow
                key={chapter.id}
                chapter={chapter}
                showDistance
                isMember={false}
                isFacilitator={leaderChapterIds?.has(chapter.id) ?? false}
              />
            ))}
          </ul>
        </>
      )}

      <div className="page-header">
        {/* Admins manage the whole network alphabetically/filterably (see
            the distance-sorting comment below) - "Find a group near
            you" is a Member-facing framing that doesn't fit that job. */}
        <h2>{admin ? t("nav.groups") : t("groups.findNearYou")}</h2>
        {admin && (
          <Link className="btn" to="/chapters/new">
            + New Group
          </Link>
        )}
      </div>

      {leaderChapters.length > 0 && (
        <>
          <h3>{t("groups.yourGroups")}</h3>
          <ul className="chapter-list" data-testid="leader-chapters" style={{ marginBottom: 32 }}>
            {leaderChapters.map((chapter) => (
              <ChapterRow
                key={chapter.id}
                chapter={chapter}
                showDistance={!admin}
                isMember={memberChapterIds.has(chapter.id)}
              />
            ))}
          </ul>
          <h3>{t("groups.allGroups")}</h3>
        </>
      )}

      {!admin && findCountries.length > 0 && (
        <div className="filter-bar">
          <select
            value={countryFilter}
            onChange={(e) => setCountryFilter(e.target.value)}
            aria-label={t("groups.filterByCountry")}
          >
            <option value="">{t("groups.allCountries")}</option>
            {findCountries.map((country) => {
              const flag = flagForCountryName(country);
              return (
                <option key={country} value={country}>
                  {country}
                  {flag ? ` ${flag}` : ""}
                </option>
              );
            })}
          </select>
        </div>
      )}

      {admin && (
        <div className="filter-bar">
          <input
            placeholder={t("groups.filterByName")}
            value={nameFilter}
            onChange={(e) => setNameFilter(e.target.value)}
          />
          <select value={countryFilter} onChange={(e) => handleCountryChange(e.target.value)}>
            <option value="">{t("groups.allCountries")}</option>
            {countries.map((country) => (
              <option key={country} value={country}>
                {country}
              </option>
            ))}
          </select>
          <select value={cityFilter} onChange={(e) => setCityFilter(e.target.value)}>
            <option value="">{t("groups.allCities")}</option>
            {cities.map((city) => (
              <option key={city} value={city}>
                {city}
              </option>
            ))}
          </select>
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
            <option value="name">{t("groups.sortAZ")}</option>
            <option value="members">{t("groups.sortMembers")}</option>
            <option value="created">{t("groups.sortCreated")}</option>
            <option value="status">{t("groups.sortStatus")}</option>
          </select>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {!visible && !error && <p className="loading">{t("common.loading")}</p>}
      {visible && admin && (
        <FilterSummary
          shown={visible.length}
          total={chapters?.length ?? 0}
          active={filtersActive}
          onClear={clearFilters}
          noun={t("filter.groups")}
        />
      )}
      {visible && (
        <ul className="chapter-list" data-testid="all-chapters">
          {visible.map((chapter) => (
            <ChapterRow
              key={chapter.id}
              chapter={chapter}
              showDistance={!admin}
              isMember={memberChapterIds.has(chapter.id)}
            />
          ))}
          {visible.length === 0 && (
            <li>
              {admin && (nameFilter || countryFilter || cityFilter)
                ? t("groups.noMatch")
                : myChapters.length > 0
                  ? t("groups.inEveryGroup")
                  : t("groups.noGroupsYet")}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
