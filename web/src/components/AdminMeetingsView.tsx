import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { ConfirmDialog } from "./ConfirmDialog";
import { FilterSummary } from "./FilterSummary";
import { flagForCountryName } from "../lib/countryCodes";
import type { ChapterSummary, HistoricalMeeting } from "../lib/types";
import { locale, t } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

function rowKey(m: HistoricalMeeting): string {
  return `${m.chapterId}-${m.date}`;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function daysFromNowIso(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

// The shared table/filter/bulk-action core behind AdminMeetings.tsx
// ("Upcoming Meetings") and AdminPastMeetings.tsx ("Past Meetings") - two
// screens that behave the same way (filters, per-chapter/country/city/
// topic breakdown, stats, clicking a row opens MeetingDetail.tsx) but
// differ in default date range and what the bulk action means: cancelling
// something that hasn't happened yet vs. deleting a historical record.
// Built on the same GSI1 range query analytics/collation already use
// (api/src/http/handler.ts's GET /admin/meetings), so it stays cheap
// regardless of how large the chat/audit-log side of the table grows -
// chapter/city/country/topic filters and totals are computed client-side
// over that already-fetched range rather than round-tripping per filter
// change.
// "Oct 17" - plus the year when it isn't this one - so the date column
// stays narrow on a phone.
function formatShortDate(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return d.toLocaleDateString(locale(), {
    month: "short",
    day: "numeric",
    year: d.getUTCFullYear() === new Date().getFullYear() ? undefined : "numeric",
    timeZone: "UTC",
  });
}

export function AdminMeetingsView({ mode }: { mode: "upcoming" | "past" }) {
  const navigate = useNavigate();
  const [meetings, setMeetings] = useState<HistoricalMeeting[] | null>(null);
  const [chapters, setChapters] = useState<ChapterSummary[] | null>(null);
  const [from, setFrom] = useState(mode === "upcoming" ? todayIso() : daysFromNowIso(-90));
  const [to, setTo] = useState(mode === "upcoming" ? daysFromNowIso(90) : todayIso());
  const [chapterFilter, setChapterFilter] = useState("");
  const [countryFilter, setCountryFilter] = useState("");
  const [cityFilter, setCityFilter] = useState("");
  const [topicFilter, setTopicFilter] = useState("");
  const [overriddenOnly, setOverriddenOnly] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chapterById = useMemo(() => new Map((chapters ?? []).map((c) => [c.id, c])), [chapters]);

  usePageLoading((!meetings || !chapters) && !error);
  useEffect(() => {
    api.listChapters().then(setChapters);
    load();
    // Runs once on mount with this screen's default range; the date inputs
    // re-trigger it with an explicit range on submit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function load(fromOverride = from, toOverride = to) {
    setError(null);
    setSelected(new Set());
    api
      .listAdminMeetings(fromOverride || undefined, toOverride || undefined)
      // A canceled upcoming meeting is off - same as it disappearing from
      // the group's own meetings list (listUpcomingMeetings). Past mode
      // keeps them: that's history, not something still coming up.
      .then((list) =>
        setMeetings(mode === "upcoming" ? list.filter((m) => m.status !== "canceled") : list),
      )
      .catch((err: unknown) => setError(String(err)));
  }

  function handleCountryChange(country: string) {
    setCountryFilter(country);
    setCityFilter("");
    setChapterFilter("");
  }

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
  const chapterOptions = useMemo(() => {
    let pool = chapters ?? [];
    if (countryFilter) pool = pool.filter((c) => c.country === countryFilter);
    if (cityFilter) pool = pool.filter((c) => c.city === cityFilter);
    return [...pool].sort((a, b) => a.name.localeCompare(b.name));
  }, [chapters, countryFilter, cityFilter]);

  // "Upcoming" and "Past" both default to a date range that includes today
  // at its boundary (see load's defaults below), so a same-day meeting
  // that hasn't started yet can otherwise land in Past, or one that
  // already has can linger in Upcoming - split here on the real
  // started/not-started signal (GET /admin/meetings), not date. Kept
  // separate from the explicit filters below (rather than folded into the
  // same pass) so FilterSummary's "total" can reflect what this mode
  // actually shows, not the broader date-range fetch underneath it.
  const inMode = useMemo(() => {
    if (!meetings) return meetings;
    return meetings.filter((m) => (mode === "upcoming" ? !m.hasStarted : Boolean(m.hasStarted)));
  }, [meetings, mode]);

  // Soonest first for upcoming, most recent first for past.
  const visible = useMemo(() => {
    if (!inMode) return inMode;
    const dir = mode === "upcoming" ? 1 : -1;
    return inMode
      .filter((m) => {
        const chapter = chapterById.get(m.chapterId);
        if (chapterFilter && m.chapterId !== chapterFilter) return false;
        if (countryFilter && chapter?.country !== countryFilter) return false;
        if (cityFilter && chapter?.city !== cityFilter) return false;
        if (
          topicFilter.trim() &&
          !(m.topic ?? "").toLowerCase().includes(topicFilter.trim().toLowerCase())
        ) {
          return false;
        }
        // A meeting with its own topic set overrides whatever the weekly
        // topic would otherwise show that week - distinct from topicFilter
        // above, which matches text regardless of whose topic it is.
        if (overriddenOnly && !m.topic) return false;
        return true;
      })
      .sort((a, b) => dir * (a.date.localeCompare(b.date) || a.time.localeCompare(b.time)));
  }, [
    mode,
    inMode,
    chapterById,
    chapterFilter,
    countryFilter,
    cityFilter,
    topicFilter,
    overriddenOnly,
  ]);

  // Upcoming meetings never have a reported attendanceCount yet (nobody
  // can report on something that hasn't happened) - RSVPs are the number
  // that's actually meaningful there, so both the stats and the table
  // column below switch on `mode` rather than always showing attendance.
  const totals = useMemo(() => {
    const list = visible ?? [];
    if (mode === "upcoming") {
      const total = list.reduce((sum, m) => sum + (m.rsvpCount ?? 0), 0);
      return {
        meetings: list.length,
        total,
        average: list.length > 0 ? total / list.length : null,
      };
    }
    const withAttendance = list.filter((m) => m.attendanceCount !== null);
    const total = withAttendance.reduce((sum, m) => sum + (m.attendanceCount ?? 0), 0);
    return {
      meetings: list.length,
      total,
      average: withAttendance.length > 0 ? total / withAttendance.length : null,
    };
  }, [visible, mode]);

  const filtersActive = Boolean(
    chapterFilter || countryFilter || cityFilter || topicFilter.trim() || overriddenOnly,
  );

  function clearFilters() {
    setChapterFilter("");
    setCountryFilter("");
    setCityFilter("");
    setTopicFilter("");
    setOverriddenOnly(false);
  }

  const allVisibleSelected =
    visible !== null && visible.length > 0 && visible.every((m) => selected.has(rowKey(m)));

  function toggleAll() {
    if (!visible) return;
    setSelected(allVisibleSelected ? new Set() : new Set(visible.map(rowKey)));
  }

  function toggleOne(key: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function confirmDeleteSelected() {
    if (selected.size === 0) return;
    setDeleting(true);
    setError(null);
    try {
      // Filtering the real meeting objects by key (rather than trying to
      // split rowKey's "<chapterId>-<date>" string back apart) - both a
      // chapter id (a UUID) and a date (YYYY-MM-DD) contain hyphens, so
      // there's no way to un-concatenate that string correctly.
      const items = (meetings ?? [])
        .filter((m) => selected.has(rowKey(m)))
        .map((m) => ({ chapterId: m.chapterId, date: m.date }));
      // Upcoming is a real (soft) cancel - RSVP'd members are notified and
      // a recurring date stays off instead of regenerating - not the hard
      // delete Past uses to purge history.
      let failedMessage: string | null = null;
      if (mode === "upcoming") {
        const { failed } = await api.cancelMeetings(items);
        if (failed.length > 0) {
          failedMessage = `Could not cancel ${failed.length} meeting(s): ${failed
            .map((f) => `${f.date} (${f.reason})`)
            .join(", ")}`;
        }
      } else {
        await api.deleteMeetings(items);
      }
      setConfirmingDelete(false);
      load();
      if (failedMessage) setError(failedMessage);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("adminMeetings.couldNotDelete"));
      setConfirmingDelete(false);
    } finally {
      setDeleting(false);
    }
  }

  const heading = mode === "upcoming" ? t("nav.upcomingMeetings") : t("nav.pastMeetings");
  const bulkActionLabel =
    mode === "upcoming" ? t("adminMeetings.cancelSelected") : t("adminMeetings.deleteSelected");
  // "Cancel" alone would collide with ConfirmDialog's own Cancel (abort)
  // button - Cancel Meetings/Delete disambiguate the two.
  const confirmActionLabel =
    mode === "upcoming" ? t("adminMeetings.cancelMeetings") : t("common.delete");
  const confirmMessage =
    mode === "upcoming"
      ? t("adminMeetings.confirmCancel", { count: selected.size })
      : t("adminMeetings.confirmDelete", { count: selected.size });
  const countColumnLabel =
    mode === "upcoming" ? t("adminMeetings.rsvps") : t("adminMeetings.attendance");
  const totalLabel =
    mode === "upcoming" ? t("adminMeetings.totalRsvps") : t("adminMeetings.totalAttendance");
  const averageLabel =
    mode === "upcoming" ? t("adminMeetings.avgRsvps") : t("adminMeetings.avgAttendance");

  return (
    <div className="page">
      <div className="page-header">
        <h2>{heading}</h2>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Link className="btn outline" to="/admin/weekly-topic">
            {t("adminMeetings.setWeeklyTopic")}
          </Link>
          {mode === "upcoming" && (
            <Link className="btn" to="/meetings/new">
              {t("newMeeting.button")}
            </Link>
          )}
        </div>
      </div>

      {/* Picking either date reloads straight away - no separate Filter
          step. Defaults to the last/next 90 days. */}
      <div className="am-range">
        <input
          type="date"
          aria-label={t("adminMeetings.from")}
          value={from}
          onChange={(e) => {
            setFrom(e.target.value);
            load(e.target.value, to);
          }}
        />
        <span aria-hidden="true">–</span>
        <input
          type="date"
          aria-label={t("adminMeetings.to")}
          value={to}
          onChange={(e) => {
            setTo(e.target.value);
            load(from, e.target.value);
          }}
        />
      </div>

      <div className="filter-bar am-filters">
        <select value={countryFilter} onChange={(e) => handleCountryChange(e.target.value)}>
          <option value="">{t("groups.allCountries")}</option>
          {countries.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={cityFilter}
          onChange={(e) => {
            setCityFilter(e.target.value);
            setChapterFilter("");
          }}
        >
          <option value="">{t("groups.allCities")}</option>
          {cities.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select value={chapterFilter} onChange={(e) => setChapterFilter(e.target.value)}>
          <option value="">{t("groups.allGroups")}</option>
          {chapterOptions.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <input
          placeholder={t("adminMeetings.filterByTopic")}
          value={topicFilter}
          onChange={(e) => setTopicFilter(e.target.value)}
        />
      </div>

      <label className="muted-toggle am-toggle">
        <input
          type="checkbox"
          checked={overriddenOnly}
          onChange={(e) => setOverriddenOnly(e.target.checked)}
        />{" "}
        {t("adminMeetings.overridesWeeklyTopic")}
      </label>

      {meetings && (
        <FilterSummary
          shown={visible?.length ?? 0}
          total={inMode?.length ?? 0}
          active={filtersActive}
          onClear={clearFilters}
          noun={t("filter.meetings")}
        />
      )}

      {error && <p className="error">{error}</p>}
      {(!visible || !chapters) && !error && <p className="loading">{t("common.loading")}</p>}
      {visible && chapters && (
        <>
          <div className="am-stats">
            <div className="stat">
              <div className="num">{totals.meetings}</div>
              <div className="label">{t("filter.meetings")}</div>
            </div>
            <div className="stat">
              <div className="num">{totals.total}</div>
              <div className="label">{totalLabel}</div>
            </div>
            <div className="stat">
              <div className="num">{totals.average !== null ? totals.average.toFixed(1) : "—"}</div>
              <div className="label">{averageLabel}</div>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
            <button
              className="btn outline"
              type="button"
              onClick={() => setConfirmingDelete(true)}
              disabled={selected.size === 0 || deleting}
            >
              {deleting ? t("adminMeetings.working") : `${bulkActionLabel} (${selected.size})`}
            </button>
          </div>

          <div className="table-scroll">
            <table className="am-table">
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleAll}
                      aria-label={t("adminMeetings.selectAll")}
                    />
                  </th>
                  <th>{t("form.date")}</th>
                  <th>{t("group.group")}</th>
                  <th className="am-num">{countColumnLabel}</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((m) => {
                  const chapter = chapterById.get(m.chapterId);
                  const key = rowKey(m);
                  return (
                    <tr
                      key={key}
                      onClick={() => navigate(`/chapters/${m.chapterId}/meetings/${m.date}`)}
                      style={{ cursor: "pointer" }}
                    >
                      <td>
                        <input
                          type="checkbox"
                          checked={selected.has(key)}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggleOne(key)}
                          aria-label={t("adminMeetings.selectMeeting", { date: m.date })}
                        />
                      </td>
                      <td className="am-date">{formatShortDate(m.date)}</td>
                      {/* Group with the topic underneath, both cut short with
                          "…" rather than widening the table past a phone. */}
                      <td className="am-main">
                        <span className="am-group">
                          {chapter
                            ? `${flagForCountryName(chapter.country)} ${chapter.name}`.trim()
                            : m.chapterId}
                        </span>
                        <span
                          className="am-topic"
                          title={m.topic ? undefined : t("adminMeetings.weeklyTopicHint")}
                        >
                          {m.topic ?? m.weeklyTopic ?? "—"}
                        </span>
                      </td>
                      <td className="am-num">
                        {mode === "upcoming" ? (
                          (m.rsvpCount ?? "—")
                        ) : m.attendanceCount !== null ? (
                          m.attendanceCount
                        ) : (
                          <span
                            style={{ color: "var(--danger)" }}
                            title={t("adminMeetings.notReported")}
                          >
                            {m.rsvpCount ?? 0}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {visible.length === 0 && (
                  <tr>
                    <td colSpan={4}>{t("adminMeetings.noMatch")}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirmingDelete}
        message={confirmMessage}
        confirmLabel={deleting ? t("adminMeetings.working") : confirmActionLabel}
        danger
        busy={deleting}
        onConfirm={confirmDeleteSelected}
        onCancel={() => setConfirmingDelete(false)}
      />
    </div>
  );
}
