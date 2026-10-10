import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../lib/api";
import { buildCsv, patternText } from "../lib/rsvpHistory";
import { HistoryLegend, HistoryStrip, RecordPill } from "../components/HistoryStrip";
import { MemberHistoryModal } from "../components/MemberHistoryModal";
import type { Chapter, RsvpReport as Report } from "../lib/types";
import { t } from "../i18n";

const PERIODS = [8, 12, 26, 52];

// A group's RSVP reliability for its Facilitators/Admins: everyone who
// RSVP'd across the last N meetings, worst record first, with when they
// tend to cancel - and the whole history as a CSV for a spreadsheet.
export function RsvpReport() {
  const { chapterId } = useParams<{ chapterId: string }>();
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [count, setCount] = useState(12);
  const [report, setReport] = useState<Report | null>(null);
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [format, setFormat] = useState<"events" | "meetings">("events");
  const [downloading, setDownloading] = useState(false);
  const [openMember, setOpenMember] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!chapterId) return;
    api
      .getChapter(chapterId)
      .then(setChapter)
      .catch(() => {});
  }, [chapterId]);

  useEffect(() => {
    if (!chapterId) return;
    setReport(null);
    api
      .getRsvpReport(chapterId, count)
      .then(setReport)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [chapterId, count]);

  async function handleDownload() {
    if (!chapterId) return;
    setDownloading(true);
    setError(null);
    try {
      const data = await api.getRsvpExport(chapterId, count);
      const blob = new Blob([buildCsv(data, format)], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const slug = (chapter?.name ?? "group").toLowerCase().replace(/[^a-z0-9]+/g, "-");
      a.download = `${slug}-rsvps-${format}-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloading(false);
    }
  }

  const dates = report?.meetings.map((m) => m.date) ?? [];
  const members = (report?.members ?? []).filter(
    (m) => !onlyFlagged || m.summary.noShows > 0 || m.summary.lateCancels >= 2,
  );

  return (
    <div className="page">
      <Link className="link-btn" to={`/chapters/${chapterId}`}>
        {t("meeting.backToGroup")}
      </Link>
      <div className="page-header" style={{ marginTop: 8 }}>
        <div>
          <h2>{t("rsvpReport.title")}</h2>
          <p className="hint" style={{ margin: "4px 0 0" }}>
            {chapter ? `${chapter.name} · ` : ""}
            {t("rsvpReport.privacy")}
          </p>
        </div>
        <label style={{ display: "inline-flex", gap: 8, alignItems: "center", fontSize: 13 }}>
          {t("rsvpReport.period")}
          <select value={count} onChange={(e) => setCount(Number(e.target.value))}>
            {PERIODS.map((n) => (
              <option key={n} value={n}>
                {t("rsvpReport.lastMeetings", { count: n })}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error && <p className="error">{error}</p>}

      <div className="admin-panel">
        <h3>{t("rsvpReport.exportTitle")}</h3>
        <div className="form-grid" style={{ maxWidth: 560 }}>
          <fieldset style={{ border: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
            <legend className="form-field" style={{ padding: 0, marginBottom: 8 }}>
              {t("rsvpReport.whatsInFile")}
            </legend>
            <label className="choice-card">
              <input
                type="radio"
                checked={format === "events"}
                onChange={() => setFormat("events")}
              />
              <span>
                <strong>{t("rsvpReport.formatEvents")}</strong>
                <span>{t("rsvpReport.formatEventsHint")}</span>
              </span>
            </label>
            <label className="choice-card">
              <input
                type="radio"
                checked={format === "meetings"}
                onChange={() => setFormat("meetings")}
              />
              <span>
                <strong>{t("rsvpReport.formatMeetings")}</strong>
                <span>{t("rsvpReport.formatMeetingsHint")}</span>
              </span>
            </label>
          </fieldset>
          <div>
            <button type="button" className="btn" disabled={downloading} onClick={handleDownload}>
              {downloading ? t("common.loading") : t("rsvpReport.download")}
            </button>
          </div>
          {chapter && (
            <p className="hint" style={{ margin: 0 }}>
              {t("rsvpReport.timezoneNote", { timezone: chapter.timezone })}
            </p>
          )}
        </div>
      </div>

      <div className="admin-panel">
        <div className="page-header" style={{ marginBottom: 8 }}>
          <h3 style={{ margin: 0 }}>
            {t("rsvpReport.members", { count: report?.members.length ?? 0 })}
          </h3>
          <label style={{ display: "inline-flex", gap: 8, alignItems: "center", fontSize: 13 }}>
            <input
              type="checkbox"
              checked={onlyFlagged}
              onChange={(e) => setOnlyFlagged(e.target.checked)}
              style={{ width: 18, height: 18, accentColor: "var(--accent)" }}
            />
            {t("rsvpReport.onlyFlagged")}
          </label>
        </div>
        {!report && !error && <p className="loading">{t("common.loading")}</p>}
        {report && (
          <>
            <HistoryLegend />
            {members.length === 0 ? (
              <p className="muted">{t("rsvpReport.empty")}</p>
            ) : (
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t("rsvpQueue.member")}</th>
                      <th className="num">{t("rsvpReport.rsvps")}</th>
                      <th className="num">{t("rsvpReport.kept")}</th>
                      <th className="num">{t("history.lateCancels")}</th>
                      <th className="num">{t("history.noShows")}</th>
                      <th>{t("rsvpReport.usuallyCancels")}</th>
                      <th>{t("rsvpQueue.lastMeetings", { count: dates.length })}</th>
                      <th>{t("rsvpQueue.record")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {members.map((m) => (
                      <tr key={m.userId}>
                        <td>
                          <button
                            type="button"
                            className="name-btn"
                            onClick={() => setOpenMember(m.userId)}
                          >
                            {m.userName}
                          </button>
                        </td>
                        <td className="num">{m.summary.total}</td>
                        <td className="num">{m.summary.kept}</td>
                        <td className="num">{m.summary.lateCancels}</td>
                        <td className="num">{m.summary.noShows}</td>
                        <td className="muted">{m.pattern ? patternText(m.pattern) : "—"}</td>
                        <td>
                          <HistoryStrip outcomes={m.outcomes} dates={dates} />
                        </td>
                        <td>
                          <RecordPill summary={m.summary} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>

      {openMember && chapterId && (
        <MemberHistoryModal
          chapterId={chapterId}
          userId={openMember}
          timeZone={chapter?.timezone}
          onClose={() => setOpenMember(null)}
        />
      )}
    </div>
  );
}
