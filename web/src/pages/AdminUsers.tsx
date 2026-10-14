import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import { decodeClaims, getIdToken } from "../lib/auth";
import { AdminUserProfileModal } from "../components/AdminUserProfileModal";
import { FilterSummary } from "../components/FilterSummary";
import { MultiSelectFilter } from "../components/MultiSelectFilter";
import { flagForCountryName } from "../lib/countryCodes";
import type { AdminUserSummary, ChapterSummary } from "../lib/types";
import { locale, t } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

// Admin-only (see NewChapter.tsx's comment) - the API itself also enforces
// this via requireAdmin. Every account in the pool, Google federation and
// phone/OTP alike (api/src/admin/users-repo.ts's listAllUsers), already
// sorted A-Z by display name server-side. Granting/revoking the single
// global Admin tier is this screen's one "manage" action, and lives in
// AdminUserProfileModal (opened by clicking a row) rather than as an
// inline row action - per-chapter Leader promotion already lives on the
// chapter roster (ChapterMembersPanel.tsx), since that's chapter-scoped,
// not account-wide.
export function AdminUsers() {
  const token = getIdToken();
  const myUserId = token ? decodeClaims(token).sub : "";

  const [users, setUsers] = useState<AdminUserSummary[] | null>(null);
  const [chapters, setChapters] = useState<ChapterSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [countryFilter, setCountryFilter] = useState<Set<string>>(new Set());
  const [chapterFilter, setChapterFilter] = useState<Set<string>>(new Set());
  const [roleFilter, setRoleFilter] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<AdminUserSummary | null>(null);

  function load() {
    api
      .listAllUsers()
      .then(setUsers)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }

  usePageLoading(!users && !error);
  useEffect(load, []);
  useEffect(() => {
    api
      .listChapters()
      .then(setChapters)
      .catch(() => {});
  }, []);

  const chaptersById = useMemo(() => new Map(chapters.map((c) => [c.id, c])), [chapters]);

  const countryOptions = useMemo(
    () =>
      [...new Set(chapters.map((c) => c.country))]
        .sort()
        .map((c) => ({ value: c, label: `${flagForCountryName(c)} ${c}`.trim() })),
    [chapters],
  );
  const chapterOptions = useMemo(
    () =>
      [...chapters]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((c) => ({ value: c.id, label: c.name })),
    [chapters],
  );
  const roleOptions = [
    { value: "admin", label: t("roles.admin") },
    { value: "leader", label: t("roles.facilitator") },
  ];

  async function handleGrantAdmin(sub: string) {
    await api.grantAdmin(sub);
    load();
  }

  async function handleRevokeAdmin(sub: string) {
    await api.revokeAdmin(sub);
    load();
  }

  async function handleSetTestNewUser(sub: string, value: boolean) {
    await api.setTestNewUser(sub, value);
    load();
  }

  const visible = users?.filter((u) => {
    const q = filter.trim().toLowerCase();
    if (q && !u.displayName.toLowerCase().includes(q) && !u.email.toLowerCase().includes(q))
      return false;

    if (countryFilter.size > 0) {
      const userCountries = u.chapterIds.map((id) => chaptersById.get(id)?.country).filter(Boolean);
      if (!userCountries.some((c) => countryFilter.has(c as string))) return false;
    }
    if (chapterFilter.size > 0 && !u.chapterIds.some((id) => chapterFilter.has(id))) return false;
    if (roleFilter.size > 0) {
      const matchesAdmin = roleFilter.has("admin") && u.isAdmin;
      const matchesLeader = roleFilter.has("leader") && u.isLeader;
      if (!matchesAdmin && !matchesLeader) return false;
    }
    return true;
  });

  const filtersActive =
    filter.trim() !== "" || countryFilter.size > 0 || chapterFilter.size > 0 || roleFilter.size > 0;

  function clearFilters() {
    setFilter("");
    setCountryFilter(new Set());
    setChapterFilter(new Set());
    setRoleFilter(new Set());
  }

  return (
    <div className="page">
      <div className="page-header">
        <h2>{t("nav.users")}</h2>
      </div>

      <div className="filter-bar">
        <input
          placeholder={t("users.filterByNameOrEmail")}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <MultiSelectFilter
          label={t("editGroup.country")}
          options={countryOptions}
          selected={countryFilter}
          onChange={setCountryFilter}
        />
        <MultiSelectFilter
          label={t("group.group")}
          options={chapterOptions}
          selected={chapterFilter}
          onChange={setChapterFilter}
        />
        <MultiSelectFilter
          label={t("users.role")}
          options={roleOptions}
          selected={roleFilter}
          onChange={setRoleFilter}
        />
      </div>

      {error && <p className="error">{error}</p>}
      {!visible && !error && <p className="loading">{t("common.loading")}</p>}
      {visible && users && (
        <FilterSummary
          shown={visible.length}
          total={users.length}
          active={filtersActive}
          onClear={clearFilters}
          noun={t("filter.users")}
        />
      )}
      {visible && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>{t("editGroup.name")}</th>
                <th>{t("auth.email")}</th>
                <th>{t("profile.phone")}</th>
                <th>{t("users.joined")}</th>
                <th>{t("users.signedUpOn")}</th>
                <th>{t("profile.meetingsAttended")}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((u) => (
                <tr key={u.sub} onClick={() => setSelected(u)} style={{ cursor: "pointer" }}>
                  <td>
                    {u.displayName}
                    {u.isAdmin && (
                      <span className="admin-badge" style={{ marginLeft: 8 }}>
                        {t("roles.admin")}
                      </span>
                    )}
                    {u.testNewUser && (
                      <span className="admin-badge" style={{ marginLeft: 8 }}>
                        {t("users.testNewUser")}
                      </span>
                    )}
                  </td>
                  <td>{u.email || "—"}</td>
                  <td>{u.phone || "—"}</td>
                  <td>{u.createdAt ? new Date(u.createdAt).toLocaleDateString(locale()) : "—"}</td>
                  <td>{u.signUpPlatform ? t(`platform.${u.signUpPlatform}`) : "—"}</td>
                  <td>{u.meetingsAttended}</td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={6}>{t("users.noMatch")}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {selected && (
        <AdminUserProfileModal
          user={selected}
          chaptersById={chaptersById}
          isSelf={selected.sub === myUserId}
          onClose={() => setSelected(null)}
          onGrantAdmin={() => handleGrantAdmin(selected.sub)}
          onRevokeAdmin={() => handleRevokeAdmin(selected.sub)}
          onSetTestNewUser={(value) => handleSetTestNewUser(selected.sub, value)}
          onDeleted={() => setUsers((list) => (list ?? []).filter((u) => u.sub !== selected.sub))}
        />
      )}
    </div>
  );
}
