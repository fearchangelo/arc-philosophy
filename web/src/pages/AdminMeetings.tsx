import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { FilterSummary } from "../components/FilterSummary";
import type { ChapterSummary, HistoricalMeeting } from "../lib/types";

function rowKey(m: HistoricalMeeting): string {
  return `${m.chapterId}-${m.date}`;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function daysFromNowIso(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

// Admin-only meeting browser across every chapter, defaulting to the next
// 90 days (upcoming) rather than the past - an Admin can still pick a past
// range in the date filter to get the old "history" view. Built on the
// same GSI1 range query analytics/collation already use (api/src/http/
// handler.ts's GET /admin/meetings), so it stays cheap regardless of how
// large the chat/audit-log side of the table grows. Chapter/city/country/
// topic filters and totals are computed client-side over that already-
// fetched range, rather than round-tripping to the server per filter
// change - the range is small enough (a handful of meetings per chapter
// per week) that this stays instant.
export function AdminMeetings() {
  const [meetings, setMeetings] = useState<HistoricalMeeting[] | null>(null);
  const [chapters, setChapters] = useState<ChapterSummary[] | null>(null);
  const [from, setFrom] = useState(todayIso());
  const [to, setTo] = useState(daysFromNowIso(90));
  const [chapterFilter, setChapterFilter] = useState("");
  const [countryFilter, setCountryFilter] = useState("");
  const [cityFilter, setCityFilter] = useState("");
  const [topicFilter, setTopicFilter] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chapterById = useMemo(() => new Map((chapters ?? []).map((c) => [c.id, c])), [chapters]);

  useEffect(() => {
    api.listChapters().then(setChapters);
    load();
    // Runs once on mount with the server's default range; the date inputs
    // re-trigger it with an explicit range on submit.
  }, []);

  function load(fromOverride = from, toOverride = to) {
    setError(null);
    setSelected(new Set());
    api
      .listAdminMeetings(fromOverride || undefined, toOverride || undefined)
      .then(setMeetings)
      .catch((err: unknown) => setError(String(err)));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    load();
  }

  function handleCountryChange(country: string) {
    setCountryFilter(country);
    setCityFilter("");
    setChapterFilter("");
  }

  const countries = useMemo(() => [...new Set((chapters ?? []).map((c) => c.country))].sort(), [chapters]);
  const cities = useMemo(() => {
    const pool = countryFilter ? (chapters ?? []).filter((c) => c.country === countryFilter) : chapters ?? [];
    return [...new Set(pool.map((c) => c.city))].sort();
  }, [chapters, countryFilter]);
  const chapterOptions = useMemo(() => {
    let pool = chapters ?? [];
    if (countryFilter) pool = pool.filter((c) => c.country === countryFilter);
    if (cityFilter) pool = pool.filter((c) => c.city === cityFilter);
    return [...pool].sort((a, b) => a.name.localeCompare(b.name));
  }, [chapters, countryFilter, cityFilter]);

  const visible = useMemo(() => {
    if (!meetings) return meetings;
    return meetings
      .filter((m) => {
        const chapter = chapterById.get(m.chapterId);
        if (chapterFilter && m.chapterId !== chapterFilter) return false;
        if (countryFilter && chapter?.country !== countryFilter) return false;
        if (cityFilter && chapter?.city !== cityFilter) return false;
        if (topicFilter.trim() && !(m.topic ?? "").toLowerCase().includes(topicFilter.trim().toLowerCase())) {
          return false;
        }
        return true;
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [meetings, chapterById, chapterFilter, countryFilter, cityFilter, topicFilter]);

  const totals = useMemo(() => {
    const list = visible ?? [];
    const withAttendance = list.filter((m) => m.attendanceCount !== null);
    const totalAttendance = withAttendance.reduce((sum, m) => sum + (m.attendanceCount ?? 0), 0);
    return {
      meetings: list.length,
      totalAttendance,
      averageAttendance: withAttendance.length > 0 ? totalAttendance / withAttendance.length : null,
    };
  }, [visible]);

  const filtersActive = Boolean(chapterFilter || countryFilter || cityFilter || topicFilter.trim());

  function clearFilters() {
    setChapterFilter("");
    setCountryFilter("");
    setCityFilter("");
    setTopicFilter("");
  }

  const allVisibleSelected = visible !== null && visible.length > 0 && visible.every((m) => selected.has(rowKey(m)));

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
      await api.deleteMeetings(items);
      setConfirmingDelete(false);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete meetings");
      setConfirmingDelete(false);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <h2>Meetings</h2>
        <Link className="btn outline" to="/admin/weekly-topic">
          Set Weekly Topic
        </Link>
      </div>

      <form className="inline-form" onSubmit={handleSubmit} style={{ flexWrap: "wrap" }}>
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <span style={{ alignSelf: "center" }}>to</span>
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <button className="btn outline" type="submit">
          Filter
        </button>
      </form>
      <p style={{ color: "var(--muted)", fontSize: 13, marginTop: -8 }}>
        Defaults to the next 90 days &mdash; pick a past range to see meeting history.
      </p>

      <div className="filter-bar">
        <select value={countryFilter} onChange={(e) => handleCountryChange(e.target.value)}>
          <option value="">All Countries</option>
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
          <option value="">All Cities</option>
          {cities.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select value={chapterFilter} onChange={(e) => setChapterFilter(e.target.value)}>
          <option value="">All Chapters</option>
          {chapterOptions.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <input placeholder="Filter by topic" value={topicFilter} onChange={(e) => setTopicFilter(e.target.value)} />
      </div>

      {meetings && (
        <FilterSummary
          shown={visible?.length ?? 0}
          total={meetings.length}
          active={filtersActive}
          onClear={clearFilters}
          noun="meetings"
        />
      )}

      <div className="stats">
        <div className="stat">
          <div className="num">{totals.meetings}</div>
          <div className="label">meetings</div>
        </div>
        <div className="stat">
          <div className="num">{totals.totalAttendance}</div>
          <div className="label">total attendance</div>
        </div>
        <div className="stat">
          <div className="num">{totals.averageAttendance !== null ? totals.averageAttendance.toFixed(1) : "—"}</div>
          <div className="label">avg. attendance / meeting</div>
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
        <button
          className="btn outline"
          type="button"
          onClick={() => setConfirmingDelete(true)}
          disabled={selected.size === 0 || deleting}
        >
          {deleting ? "Deleting…" : `Delete Selected (${selected.size})`}
        </button>
      </div>

      {error && <p className="error">{error}</p>}
      {(!visible || !chapters) && !error && <p className="loading">Loading&hellip;</p>}
      {visible && chapters && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>
                  <input type="checkbox" checked={allVisibleSelected} onChange={toggleAll} aria-label="Select all" />
                </th>
                <th>Date</th>
                <th>Chapter</th>
                <th>Topic</th>
                <th>Attendance</th>
                <th>Photo</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((m) => {
                const chapter = chapterById.get(m.chapterId);
                const key = rowKey(m);
                return (
                  <tr key={key}>
                    <td>
                      <input
                        type="checkbox"
                        checked={selected.has(key)}
                        onChange={() => toggleOne(key)}
                        aria-label={`Select meeting on ${m.date}`}
                      />
                    </td>
                    <td>{m.date}</td>
                    <td>{chapter ? `${chapter.name}, ${chapter.city}` : m.chapterId}</td>
                    <td>{m.topic ?? "—"}</td>
                    <td>{m.attendanceCount ?? "—"}</td>
                    <td>
                      {m.photoUrl ? (
                        <img src={m.photoUrl} alt="" style={{ width: 40, height: 40, objectFit: "cover" }} />
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={6}>No meetings match.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={confirmingDelete}
        message={`Delete ${selected.size} meeting(s)? This cannot be undone.`}
        confirmLabel={deleting ? "Deleting…" : "Delete"}
        danger
        busy={deleting}
        onConfirm={confirmDeleteSelected}
        onCancel={() => setConfirmingDelete(false)}
      />
    </div>
  );
}
